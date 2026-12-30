import { createKit } from '../assets/kit.mjs'
import { edgePoints, graphBounds, middleOf } from './geometry.js'
import { fontOf, layLabel, penFont, sizeOf } from './lettering.js'

export const INKS = { fine: '#173651', brush: '#241e29', pencil: '#383c3b' }
const ACCENTS = { fine: '#ffd34b', brush: '#ff845e', pencil: '#a1cbbb' }
const FILL = { fine: '#ffd34b', brush: '#ff9270', pencil: '#b8d9c9' }
const ICON_INK = '#173651', ICON_ACCENT = '#ffd34b'

const LIGHT_INK = '#f2f0ea'
export const isDark = color => [1, 3, 5].reduce((sum, i, at) => sum + parseInt(color.slice(i, i + 2), 16) * [.3, .59, .11][at], 0) < 110
/** The pen's own ink, or a light one where that would disappear. */
export const inkOn = (graph, background = graph.paper) => isDark(background) ? LIGHT_INK : INKS[graph.pen]

export const escapeHtml = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
export const defaultColor = graph => FILL[graph.pen]

function seedOf(id) {
  let hash = 2166136261
  for (const letter of id) hash = Math.imul(hash ^ letter.charCodeAt(0), 16777619)
  return hash >>> 0
}

// The kit has fixed colours. Swapping them in its output keeps the kit an exact copy of Galley's.
const recolor = (svg, colors) => svg.replace(/"(#[0-9a-f]{3,6})"/gi, (whole, color) => Object.hasOwn(colors, color) ? `"${colors[color]}"` : whole)
const reletter = (svg, graph) => svg.replaceAll(`font-family="${penFont(graph)}, sans-serif"`, `font-family="${fontOf(graph)}, sans-serif"`)

export const readIcon = source => source.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')

function drawIcon(content, x, y, size, ink, accent) {
  return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${(size / 64).toFixed(4)})" stroke-linecap="round" stroke-linejoin="round">` +
    recolor(content, { [ICON_INK]: ink, [ICON_ACCENT]: accent }) + '</g>'
}

function drawShape(kit, { kind, w, h, label }, tone) {
  switch (kind) {
    case 'text': case 'icon': return ''
    case 'frame': return kit.frame(0, 0, w, h, label)
    case 'phone': return kit.phoneScreen(0, 0, w, h)
    case 'browser': return kit.browserScreen(0, 0, w, h)
    default: return kit[kind](0, 0, w, h, tone)
  }
}

// The kit puts its marker in the middle of the shape. With an icon the words are lower.
function moveMarker(shape, color, by) {
  const start = shape.indexOf(`<path fill="${color}"`), end = shape.indexOf('/>', start) + 2
  return start < 0 ? shape : `${shape.slice(0, start)}<g transform="translate(0 ${by.toFixed(1)})">${shape.slice(start, end)}</g>${shape.slice(end)}`
}

/** A shape at 0,0. Moving it only changes the transform around this. */
export function drawNode(graph, node, { measure, icons }) {
  const kit = createKit(graph.pen, seedOf(node.id))
  const color = node.color ?? FILL[graph.pen], ink = node.ink ?? inkOn(graph)
  const isScreen = node.kind === 'phone' || node.kind === 'browser'
  // A thin marker line cannot carry words on dark paper, so there it fills the shape.
  const usesPen = node.fill === 'pen' && !isScreen && !(graph.pen === 'fine' && isDark(graph.paper))
  const paper = node.fill === 'none' || usesPen ? graph.paper : color
  const colors = { [INKS[graph.pen]]: ink, [ACCENTS[graph.pen]]: color, [FILL[graph.pen]]: color, '#fff': paper }
  const shape = recolor(drawShape(kit, node, usesPen ? 1 : 0), colors)
  if (node.kind === 'frame') {
    const wash = node.fill === 'none' ? '' : `<rect width="${node.w}" height="${node.h}" fill="${color}" opacity="${node.fill === 'pen' ? .16 : .4}"/>`
    return wash + reletter(shape, graph)
  }
  const isFilled = node.fill !== 'none' && node.kind !== 'text' && node.kind !== 'icon'
  const wordInk = node.ink ?? inkOn(graph, isFilled ? color : graph.paper)
  const wordColors = { ...colors, [INKS[graph.pen]]: wordInk }
  const { lines, size, center, lineAt, icon } = layLabel(graph, node, measure)
  const words = lines.map((line, i) => recolor(kit.text(center, lineAt(i), line, size), wordColors)).join('')
  // On a solid fill the marker would be the same colour as the shape.
  const accent = isFilled && !(usesPen && graph.pen === 'fine') ? '#ffffff' : color
  const content = node.icon && Object.hasOwn(icons, node.icon) ? icons[node.icon] : ''
  const isUnderIcon = usesPen && graph.pen === 'fine' && node.icon && lines.length
  const drawn = isUnderIcon ? moveMarker(shape, color, (lineAt(0) + lineAt(lines.length - 1)) / 2 - node.h / 2) : shape
  return drawn + (content && drawIcon(content, icon.x, icon.y, icon.size, wordInk, accent)) + reletter(words, graph)
}

export function drawEdge(graph, edge) {
  const kit = createKit(graph.pen, seedOf(edge.id))
  const ink = edge.ink ?? inkOn(graph)
  const points = edgePoints(graph, edge)
  const head = edge.end === 'none' ? undefined : edge.end
  let svg = kit.line(points, { route: edge.route, head, dashed: edge.dashed })
  if (edge.start !== 'none') svg += startHead(kit, points, edge.start)
  if (edge.label) {
    const [x, y] = middleOf(points), size = sizeOf(graph, edge) * .88
    const lines = edge.label.split('\n')
    svg += lines.map((line, i) => kit.label(x, y + (i - (lines.length - 1) / 2) * size * 1.2, line, size)).join('')
      .replaceAll('stroke:white', `stroke:${graph.paper}`)
  }
  return reletter(recolor(svg, { [INKS[graph.pen]]: ink }), graph)
}

// The kit puts a head on the end of a line, so the start gets a very short line of its own.
function startHead(kit, points, head) {
  const [tip, next] = points
  const far = Math.hypot(next[0] - tip[0], next[1] - tip[1]) || 1
  const near = [tip[0] + (next[0] - tip[0]) / far * 8, tip[1] + (next[1] - tip[1]) / far * 8]
  return kit.line([near, tip], { head })
}

export function wholeSvg(graph, tools, { style = '', margin = 40 } = {}) {
  const box = graphBounds(graph)
  const x = Math.floor(box.x - margin), y = Math.floor(box.y - margin), w = Math.ceil(box.w + margin * 2), h = Math.ceil(box.h + margin * 2)
  const place = node => `<g transform="translate(${node.x} ${node.y})">${drawNode(graph, node, tools)}</g>`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}" role="img">` +
    `<title>${escapeHtml(graph.title)}</title>${style && `<style>${style}</style>`}` +
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${graph.paper}"/>` +
    graph.nodes.filter(node => node.kind === 'frame').map(place).join('') +
    graph.edges.map(edge => drawEdge(graph, edge)).join('') +
    graph.nodes.filter(node => node.kind !== 'frame').map(place).join('') + '</svg>'
}
