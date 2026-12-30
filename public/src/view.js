import { drawEdge, drawNode, isDark } from './draw.js'
import { edgePoints, nodeById } from './geometry.js'

const SVG = 'http://www.w3.org/2000/svg'
const at = (node, x, y) => `translate(${node.x + node.w * x} ${node.y + node.h * y})`
export const CORNERS = { nw: [0, 0], ne: [1, 0], sw: [0, 1], se: [1, 1] }
export const PORTS = { top: [.5, 0, 0, -1], right: [1, .5, 1, 0], bottom: [.5, 1, 0, 1], left: [0, .5, -1, 0] }

// Keeps one <g> for each part and touches only what changed.
function sync(layer, parts, draw) {
  const old = new Map([...layer.children].map(child => [child.dataset.id, child]))
  parts.forEach((part, i) => {
    let group = old.get(part.id)
    if (!group) {
      group = document.createElementNS(SVG, 'g')
      group.dataset.id = part.id
      group.tabIndex = 0
      group.setAttribute('role', 'button')
    }
    old.delete(part.id)
    const { markup, transform, name, className } = draw(part)
    if (group.drawn !== markup) { group.innerHTML = markup; group.drawn = markup }
    if (transform) group.setAttribute('transform', transform)
    group.setAttribute('class', className)
    group.setAttribute('aria-label', name)
    // Moving an element drops its focus, so only do it when the order is wrong.
    if (layer.children[i] !== group) layer.insertBefore(group, layer.children[i] ?? null)
  })
  old.forEach(child => child.remove())
}

export function createView(tools) {
  const layers = Object.fromEntries(['frames', 'edges', 'nodes', 'overlay', 'world'].map(id => [id, document.getElementById(id)]))
  const cache = new Map()
  const once = (id, key, make) => {
    const known = cache.get(id)
    if (known?.key === key) return known.markup
    const markup = make()
    cache.set(id, { key, markup })
    return markup
  }
  const drawPart = graph => node => {
    const { x, y, ...rest } = node
    const key = JSON.stringify([rest, graph.pen, graph.font, graph.paper])
    return {
      markup: once(node.id, key, () => `<rect class="hit" width="${node.w}" height="${node.h}"/>${drawNode(graph, node, tools)}`),
      transform: `translate(${x} ${y})`, name: node.label || node.kind, className: 'node'
    }
  }
  const drawLine = graph => edge => {
    const points = edgePoints(graph, edge)
    const key = JSON.stringify([edge, points, graph.pen, graph.font, graph.paper])
    const name = id => { const node = nodeById(graph, id); return node.label || node.kind }
    return {
      markup: once(edge.id, key, () => `<polyline class="hit" points="${points.join(' ')}"/>${drawEdge(graph, edge)}`),
      name: `Arrow from ${name(edge.from)} to ${name(edge.to)}`, className: 'edge'
    }
  }

  function overlay({ graph, selection, view, mode }) {
    const size = 1 / view.k
    const nodes = graph.nodes.filter(node => selection.has(node.id))
    const lines = graph.edges.filter(edge => selection.has(edge.id)).map(edge => `<polyline class="edge-on" points="${edgePoints(graph, edge).join(' ')}"/>`)
    const boxes = nodes.map(node => `<rect class="outline" x="${node.x - 4}" y="${node.y - 4}" width="${node.w + 8}" height="${node.h + 8}" rx="4"/>`)
    const [only] = nodes
    const handles = nodes.length !== 1 || mode.kind === 'move' || mode.kind === 'connect' ? [] : [
      ...Object.entries(CORNERS).map(([name, [x, y]]) => `<rect class="grip ${name}" data-corner="${name}" transform="${at(only, x, y)} translate(${(x * 2 - 1) * 4} ${(y * 2 - 1) * 4}) scale(${size})" x="-5" y="-5" width="10" height="10" rx="2"/>`),
      ...Object.entries(PORTS).map(([side, [x, y, dx, dy]]) => `<g class="port" data-side="${side}" transform="${at(only, x, y)} translate(${dx * (4 + 20 * size)} ${dy * (4 + 20 * size)}) scale(${size})"><title>Click for a connected step. Drag to join.</title><circle class="reach" r="15"/><circle r="9"/><path d="M-4 0H4M0 -4V4"/></g>`)]
    const extra = mode.kind === 'connect' ? `<path class="wire" d="M${mode.from.join(' ')}L${mode.to.join(' ')}"/>` +
        (mode.target ? `<rect class="outline" x="${mode.target.x - 6}" y="${mode.target.y - 6}" width="${mode.target.w + 12}" height="${mode.target.h + 12}" rx="6"/>` : '')
      : mode.kind === 'marquee' ? `<rect class="marquee" x="${mode.box.x}" y="${mode.box.y}" width="${mode.box.w}" height="${mode.box.h}"/>` : ''
    return [...lines, ...boxes, ...handles, extra].join('')
  }

  return function render(state) {
    const { graph, view } = state
    sync(layers.frames, graph.nodes.filter(node => node.kind === 'frame'), drawPart(graph))
    sync(layers.edges, graph.edges, drawLine(graph))
    sync(layers.nodes, graph.nodes.filter(node => node.kind !== 'frame'), drawPart(graph))
    layers.overlay.innerHTML = overlay(state)
    layers.world.setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.k})`)
    const dots = document.getElementById('dots')
    dots.setAttribute('patternTransform', `translate(${view.x} ${view.y}) scale(${view.k})`)
    const stage = document.getElementById('stage')
    stage.style.background = graph.paper
    const isDarkPaper = isDark(graph.paper)
    dots.firstElementChild.style.fill = isDarkPaper ? '#ffffff30' : ''
    const empty = document.getElementById('empty')
    empty.hidden = graph.nodes.length > 0
    empty.style.color = isDarkPaper ? '#ffffff' : ''
    document.getElementById('zoom-reset').textContent = `${Math.round(view.k * 100)}%`
  }
}
