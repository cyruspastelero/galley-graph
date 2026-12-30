import { boundsOf, parentOf } from './geometry.js'

const GAP_ACROSS = 44, GAP_ALONG = 90, PAD = 28, TITLE = 50

// Longest path from a start. Edges that close a loop are ignored.
function ranks(ids, links) {
  const next = new Map(ids.map(id => [id, links.filter(([a, b]) => a === id && b !== id).map(([, b]) => b)]))
  const rank = new Map(ids.map(id => [id, 0])), state = new Map(), order = []
  const forward = new Map(ids.map(id => [id, []]))
  const visit = id => {
    state.set(id, 'open')
    for (const to of next.get(id)) {
      if (state.get(to) === 'open') continue
      forward.get(id).push(to)
      if (!state.has(to)) visit(to)
    }
    state.set(id, 'done')
    order.unshift(id)
  }
  const arrivals = new Set(links.map(([, b]) => b))
  for (const id of [...ids.filter(id => !arrivals.has(id)), ...ids]) if (!state.has(id)) visit(id)
  for (const id of order) for (const to of forward.get(id)) rank.set(to, Math.max(rank.get(to), rank.get(id) + 1))
  return rank
}

function sortLayers(layers, links) {
  for (let pass = 0; pass < 6; pass++) {
    const isDown = pass % 2 === 0
    const place = new Map(layers.flatMap(layer => layer.map((id, i) => [id, i - (layer.length - 1) / 2])))
    for (const layer of layers) {
      const pull = new Map(layer.map(id => {
        const near = links.flatMap(([a, b]) => (isDown ? b === id ? [a] : [] : a === id ? [b] : [])).filter(other => !layer.includes(other))
        return [id, near.length ? near.reduce((sum, other) => sum + place.get(other), 0) / near.length : place.get(id)]
      }))
      layer.sort((a, b) => pull.get(a) - pull.get(b))
    }
  }
}

function arrange(boxes, links, direction, labelRoom) {
  const [along, across, long, wide] = direction === 'LR' ? ['x', 'y', 'w', 'h'] : ['y', 'x', 'h', 'w']
  const byId = new Map(boxes.map(box => [box.id, box]))
  const rank = ranks([...byId.keys()], links)
  const layers = Array.from({ length: Math.max(0, ...rank.values()) + 1 }, (_, i) => [...byId.keys()].filter(id => rank.get(id) === i))
  sortLayers(layers, links)
  const placed = new Map()
  let start = 0
  for (const layer of layers) {
    const depth = Math.max(...layer.map(id => byId.get(id)[long]))
    const total = layer.reduce((sum, id) => sum + byId.get(id)[wide], GAP_ACROSS * (layer.length - 1))
    let at = -total / 2
    for (const id of layer) {
      const box = byId.get(id)
      placed.set(id, { ...box, [along]: start + (depth - box[long]) / 2, [across]: at })
      at += box[wide] + GAP_ACROSS
    }
    start += depth + Math.max(GAP_ALONG, labelRoom)
  }
  return placed
}

// Lays out each group on its own, then treats it as one shape in the level above.
export function tidy(graph, direction = graph.direction) {
  if (!graph.nodes.length) return { ...graph, direction }
  const parent = new Map(graph.nodes.map(node => [node.id, parentOf(graph, node)]))
  const labelRoom = direction === 'LR' ? Math.max(0, ...graph.edges.map(edge => edge.label.length * 9 + 50)) : 0
  const result = new Map()
  const childIn = (level, id) => {
    let at = id
    while (at !== null && parent.get(at) !== level) at = parent.get(at)
    return at
  }
  const layOut = level => {
    const children = graph.nodes.filter(node => parent.get(node.id) === level).map(node => {
      if (node.kind !== 'frame') return node
      const inner = layOut(node.id)
      if (!inner.length) return node
      const box = boundsOf(inner)
      return { ...node, x: box.x - PAD, y: box.y - TITLE, w: box.w + PAD * 2, h: box.h + TITLE + PAD }
    })
    const links = graph.edges.map(edge => [childIn(level, edge.from), childIn(level, edge.to)])
      .filter(([a, b]) => a !== null && b !== null && a !== b)
    const placed = arrange(children, links, direction, labelRoom)
    for (const child of children) {
      const moved = placed.get(child.id), dx = moved.x - child.x, dy = moved.y - child.y
      result.set(child.id, moved)
      for (const [id, node] of result) {
        if (id !== child.id && childIn(level, id) === child.id) result.set(id, { ...node, x: node.x + dx, y: node.y + dy })
      }
    }
    return [...placed.values()]
  }
  const before = boundsOf(graph.nodes), after = boundsOf(layOut(null))
  const dx = Math.round(before.x - after.x), dy = Math.round(before.y - after.y)
  const nodes = graph.nodes.map(node => {
    const moved = result.get(node.id)
    return { ...moved, x: Math.round(moved.x + dx), y: Math.round(moved.y + dy) }
  })
  return { ...graph, direction, nodes }
}
