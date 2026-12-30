// The graph is plain data. Every function returns a new graph and leaves the old one alone.
export const PENS = ['fine', 'brush', 'pencil']
export const FONTS = ['Patrick Hand', 'Shantell Sans', 'Kalam', 'Architects Daughter']
export const ROUTES = ['straight', 'elbow', 'curved']
export const HEADS = ['none', 'arrow', 'open', 'dot']
export const SIDES = ['auto', 'top', 'right', 'bottom', 'left']
export const FILLS = ['none', 'pen', 'solid']
export const DIRECTIONS = ['LR', 'TD']

export const KINDS = {
  box: { name: 'Step', w: 160, h: 70 },
  rounded: { name: 'Rounded', w: 160, h: 70 },
  pill: { name: 'Start or end', w: 160, h: 56 },
  diamond: { name: 'Decision', w: 170, h: 120 },
  circle: { name: 'Circle', w: 110, h: 110 },
  database: { name: 'Database', w: 130, h: 110 },
  document: { name: 'Document', w: 150, h: 100 },
  cloud: { name: 'Outside service', w: 180, h: 110 },
  sticky: { name: 'Note', w: 150, h: 120, fill: 'solid' },
  phone: { name: 'Phone screen', w: 130, h: 220 },
  browser: { name: 'Browser screen', w: 220, h: 150 },
  frame: { name: 'Group', w: 420, h: 260 },
  text: { name: 'Text', w: 160, h: 40 },
  icon: { name: 'Icon', w: 100, h: 100 }
}
const LEAST = 24, MOST = 4000, FARTHEST = 1e6
const ID = /^[a-z][a-z0-9]{0,23}$/
const COLOR = /^#[0-9a-f]{6}$/i
const ICON = /^[a-z][a-z0-9-]{0,39}$/

export function newId(prefix) {
  return prefix + Array.from(crypto.getRandomValues(new Uint8Array(8)), byte => (byte % 36).toString(36)).join('')
}

export function emptyGraph() {
  return { version: 1, title: 'Untitled graph', pen: 'fine', font: null, paper: '#ffffff', direction: 'LR', nodes: [], edges: [] }
}

export function makeNode(kind, more = {}) {
  const { w, h, fill = 'none' } = KINDS[kind]
  return { id: newId('n'), kind, x: 0, y: 0, w, h, label: '', icon: null, iconSize: 36, fill, color: null, ink: null, size: null, ...more }
}

export const addNode = (graph, node) => ({ ...graph, nodes: [...graph.nodes, node] })

export function addEdge(graph, from, to, more = {}) {
  const edge = {
    id: newId('e'), from, to, label: '', route: 'elbow', start: 'none', end: 'arrow', dashed: false,
    ink: null, size: null, bend: .5, fromSide: 'auto', toSide: 'auto', ...more
  }
  return { ...graph, edges: [...graph.edges, edge] }
}

const patchIn = (list, ids, patch) => list.map(item => ids.has(item.id)
  ? { ...item, ...(typeof patch === 'function' ? patch(item) : patch) } : item)
export const patchNodes = (graph, ids, patch) => ({ ...graph, nodes: patchIn(graph.nodes, ids, patch) })
export const patchEdges = (graph, ids, patch) => ({ ...graph, edges: patchIn(graph.edges, ids, patch) })

export function removeParts(graph, ids) {
  return {
    ...graph,
    nodes: graph.nodes.filter(node => !ids.has(node.id)),
    edges: graph.edges.filter(edge => !ids.has(edge.id) && !ids.has(edge.from) && !ids.has(edge.to))
  }
}

export function copyParts(graph, ids) {
  return {
    nodes: graph.nodes.filter(node => ids.has(node.id)),
    edges: graph.edges.filter(edge => ids.has(edge.from) && ids.has(edge.to))
  }
}

export function pasteParts(graph, parts, offset = 30) {
  const renamed = new Map(parts.nodes.map(node => [node.id, newId('n')]))
  const nodes = parts.nodes.map(node => ({ ...node, id: renamed.get(node.id), x: node.x + offset, y: node.y + offset }))
  const edges = parts.edges.map(edge => ({ ...edge, id: newId('e'), from: renamed.get(edge.from), to: renamed.get(edge.to) }))
  return {
    graph: { ...graph, nodes: [...graph.nodes, ...nodes], edges: [...graph.edges, ...edges] },
    ids: new Set(renamed.values())
  }
}

const isText = (value, most) => typeof value === 'string' && value.length <= most
const isWithin = (value, low, high) => Number.isFinite(value) && value >= low && value <= high
const isColor = value => value === null || (typeof value === 'string' && COLOR.test(value))
const isSize = value => value === null || isWithin(value, 8, 96)

const GRAPH_RULES = {
  title: v => isText(v, 200), pen: v => PENS.includes(v), font: v => v === null || FONTS.includes(v),
  paper: v => v !== null && isColor(v), direction: v => DIRECTIONS.includes(v)
}
const NODE_RULES = {
  id: v => isText(v, 24) && ID.test(v), kind: v => typeof v === 'string' && Object.hasOwn(KINDS, v),
  x: v => isWithin(v, -FARTHEST, FARTHEST), y: v => isWithin(v, -FARTHEST, FARTHEST),
  w: v => isWithin(v, LEAST, MOST), h: v => isWithin(v, LEAST, MOST),
  label: v => isText(v, 5000), icon: v => v === null || (isText(v, 40) && ICON.test(v)), iconSize: v => isWithin(v, 8, 400),
  fill: v => FILLS.includes(v), color: isColor, ink: isColor, size: isSize
}
const EDGE_RULES = {
  id: v => isText(v, 24) && ID.test(v), from: v => isText(v, 24), to: v => isText(v, 24),
  label: v => isText(v, 1000), route: v => ROUTES.includes(v), start: v => HEADS.includes(v), end: v => HEADS.includes(v),
  dashed: v => typeof v === 'boolean', ink: isColor, size: isSize, bend: v => isWithin(v, 0, 1),
  fromSide: v => SIDES.includes(v), toSide: v => SIDES.includes(v)
}

// Copies known fields only, so nothing unexpected survives opening a file.
function check(value, rules, name) {
  if (!value || typeof value !== 'object') throw new Error(`${name} is not an object.`)
  return Object.fromEntries(Object.entries(rules).map(([key, isValid]) => {
    if (!isValid(value[key])) throw new Error(`${name} has a bad "${key}".`)
    return [key, value[key]]
  }))
}

export function parseGraph(source) {
  let raw
  try {
    raw = JSON.parse(source)
  } catch (error) {
    throw new Error(`The file is not valid JSON: ${error.message}`, { cause: error })
  }
  if (!raw || !Array.isArray(raw.nodes) || !Array.isArray(raw.edges)) throw new Error('This is not a Galley Graph file.')
  if (raw.version !== 1) throw new Error(`This file uses ${Number.isFinite(raw.version) ? `version ${raw.version}` : 'an unknown version'}. This app reads version 1.`)
  const nodes = raw.nodes.map((node, i) => check(node, NODE_RULES, `Node ${i + 1}`))
  const edges = raw.edges.map((edge, i) => check(edge, EDGE_RULES, `Arrow ${i + 1}`))
  const nodeIds = new Set(nodes.map(node => node.id))
  if (new Set([...nodes, ...edges].map(part => part.id)).size !== nodes.length + edges.length) throw new Error('Two parts of this file share an id.')
  edges.forEach((edge, i) => {
    if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) throw new Error(`Arrow ${i + 1} points at a shape that is not in the file.`)
  })
  return { version: 1, ...check(raw, GRAPH_RULES, 'The graph'), nodes, edges }
}

// Changes that share a merge key, such as the steps of one drag, become one undo.
export function createHistory(first, limit = 200) {
  let past = [], future = [], present = first, open = null
  return {
    get present() { return present },
    change(next, merge = null) {
      if (next === present) return
      if (merge === null || merge !== open) past = [...past.slice(1 - limit), present]
      open = merge
      future = []
      present = next
    },
    settle() { open = null },
    undo() {
      open = null
      if (past.length) { future = [present, ...future]; present = past.at(-1); past = past.slice(0, -1) }
      return present
    },
    redo() {
      open = null
      if (future.length) { past = [...past, present]; [present, ...future] = future }
      return present
    },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0
  }
}
