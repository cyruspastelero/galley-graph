const OUT = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] }
const STUB = 26

export const centerOf = node => [node.x + node.w / 2, node.y + node.h / 2]
export const nodeById = (graph, id) => graph.nodes.find(node => node.id === id)

export function inside(node, [px, py]) {
  const u = (px - node.x) / node.w * 2 - 1, v = (py - node.y) / node.h * 2 - 1
  if (node.kind === 'circle') return u * u + v * v <= 1
  if (node.kind === 'diamond') return Math.abs(u) + Math.abs(v) <= 1
  return Math.abs(u) <= 1 && Math.abs(v) <= 1
}

// Walks out from a point inside the shape to its outline.
function outline(node, start, direction) {
  let near = 0, far = node.w + node.h
  const at = t => [start[0] + direction[0] * t, start[1] + direction[1] * t]
  for (let i = 0; i < 24; i++) {
    const middle = (near + far) / 2
    if (inside(node, at(middle))) near = middle
    else far = middle
  }
  return at(near)
}

function autoSides(a, b, direction) {
  if (a.id === b.id) return ['right', 'top']
  const [ax, ay] = centerOf(a), [bx, by] = centerOf(b)
  const gapX = Math.abs(bx - ax) - (a.w + b.w) / 2, gapY = Math.abs(by - ay) - (a.h + b.h) / 2
  // Room for an arrow in the graph's own direction wins over the wider gap.
  const isAcross = direction === 'LR' ? gapX >= 36 || gapX >= gapY : gapY < 36 && gapX >= gapY
  if (isAcross) return bx >= ax ? ['right', 'left'] : ['left', 'right']
  return by >= ay ? ['bottom', 'top'] : ['top', 'bottom']
}

// Arrows between the same two shapes sit next to each other.
function lane(graph, edge) {
  const same = graph.edges.filter(other => (other.from === edge.from && other.to === edge.to) ||
    (other.from === edge.to && other.to === edge.from))
  const index = same.findIndex(other => other.id === edge.id)
  return index < 0 ? 0 : (index - (same.length - 1) / 2) * 22
}

function port(node, side, shift) {
  const [cx, cy] = centerOf(node), out = OUT[side]
  const reach = (out[0] ? node.h : node.w) * .35
  const by = Math.max(-reach, Math.min(reach, shift))
  return outline(node, out[0] ? [cx, cy + by] : [cx + by, cy], out)
}

function elbow(a, b, da, db, bend) {
  const p = [a[0] + da[0] * STUB, a[1] + da[1] * STUB], q = [b[0] + db[0] * STUB, b[1] + db[1] * STUB]
  if (!!da[0] !== !!db[0]) {
    const corner = da[0] ? [b[0], a[1]] : [a[0], b[1]]
    const leaves = (corner[0] - a[0]) * da[0] + (corner[1] - a[1]) * da[1]
    const arrives = (corner[0] - b[0]) * db[0] + (corner[1] - b[1]) * db[1]
    if (leaves > 0 && arrives > 0) return [a, corner, b]
    return [a, p, da[0] ? [p[0], q[1]] : [q[0], p[1]], q, b]
  }
  const main = da[0] ? 0 : 1, sign = da[main]
  const at = (along, across) => main ? [across, along] : [along, across]
  const straightAcross = along => [a, at(along, a[1 - main]), at(along, b[1 - main]), b]
  if (sign === db[main]) return straightAcross(sign > 0 ? Math.max(p[main], q[main]) : Math.min(p[main], q[main]))
  if ((b[main] - a[main]) * sign > 0) return straightAcross(a[main] + (b[main] - a[main]) * bend)
  const middle = a[1 - main] + (b[1 - main] - a[1 - main]) * bend
  return [a, p, at(p[main], middle), at(q[main], middle), q, b]
}

function curve(a, b, da, db) {
  const pull = Math.max(46, Math.hypot(b[0] - a[0], b[1] - a[1]) * .45)
  const p = [a[0] + da[0] * pull, a[1] + da[1] * pull], q = [b[0] + db[0] * pull, b[1] + db[1] * pull]
  const at = t => [0, 1].map(i => (1 - t) ** 3 * a[i] + 3 * (1 - t) ** 2 * t * p[i] + 3 * (1 - t) * t * t * q[i] + t ** 3 * b[i])
  return [a, at(.2), at(.4), at(.6), at(.8), b]
}

export function edgePoints(graph, edge) {
  const from = nodeById(graph, edge.from), to = nodeById(graph, edge.to)
  const shift = lane(graph, edge)
  const isAuto = edge.fromSide === 'auto' && edge.toSide === 'auto'
  if (edge.route === 'straight' && isAuto && from !== to) {
    const a = centerOf(from), b = centerOf(to)
    const far = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const way = [(b[0] - a[0]) / far, (b[1] - a[1]) / far]
    // Measured in one fixed direction, so A to B and B to A move apart.
    const side = edge.from < edge.to ? shift : -shift
    const move = ([x, y]) => [x - way[1] * side, y + way[0] * side]
    return [outline(from, move(a), way), outline(to, move(b), way.map(v => -v))]
  }
  const auto = autoSides(from, to, graph.direction)
  const sides = [edge.fromSide === 'auto' ? auto[0] : edge.fromSide, edge.toSide === 'auto' ? auto[1] : edge.toSide]
  const a = port(from, sides[0], shift), b = port(to, sides[1], shift)
  if (from === to && edge.route === 'straight') return elbow(a, b, OUT[sides[0]], OUT[sides[1]], .5)
  if (edge.route === 'straight') return [a, b]
  return edge.route === 'curved' ? curve(a, b, OUT[sides[0]], OUT[sides[1]]) : elbow(a, b, OUT[sides[0]], OUT[sides[1]], edge.bend)
}

export function middleOf(points) {
  const lengths = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1]))
  let left = lengths.reduce((sum, v) => sum + v, 0) / 2
  for (let i = 0; i < lengths.length; i++) {
    if (left <= lengths[i]) {
      const t = lengths[i] ? left / lengths[i] : 0
      return [points[i][0] + (points[i + 1][0] - points[i][0]) * t, points[i][1] + (points[i + 1][1] - points[i][1]) * t]
    }
    left -= lengths[i]
  }
  return points[0]
}

export function boundsOf(boxes) {
  if (!boxes.length) return { x: 0, y: 0, w: 640, h: 400 }
  const x = Math.min(...boxes.map(b => b.x)), y = Math.min(...boxes.map(b => b.y))
  return { x, y, w: Math.max(...boxes.map(b => b.x + b.w)) - x, h: Math.max(...boxes.map(b => b.y + b.h)) - y }
}

export function graphBounds(graph) {
  const bends = graph.edges.flatMap(edge => edgePoints(graph, edge)).map(([x, y]) => ({ x, y, w: 0, h: 0 }))
  return boundsOf([...graph.nodes, ...bends])
}

const holds = (frame, node) => frame.id !== node.id && node.x >= frame.x && node.y >= frame.y &&
  node.x + node.w <= frame.x + frame.w && node.y + node.h <= frame.y + frame.h &&
  (node.kind !== 'frame' || node.w * node.h < frame.w * frame.h)

export const membersOf = (graph, frame) => new Set(graph.nodes.filter(node => holds(frame, node)).map(node => node.id))

export function parentOf(graph, node) {
  return graph.nodes.filter(other => other.kind === 'frame' && holds(other, node)).sort((a, b) => a.w * a.h - b.w * b.h)[0]?.id ?? null
}
