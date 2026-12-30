import { parentOf } from './geometry.js'

const BRACKETS = {
  box: ['[', ']'], rounded: ['(', ')'], pill: ['([', '])'], diamond: ['{', '}'], circle: ['((', '))'], database: ['[(', ')]'],
  sticky: ['[', ']'], phone: ['[', ']'], browser: ['[', ']'], text: ['[', ']'], icon: ['[', ']']
}
const NAMED = { document: 'doc', cloud: 'cloud' }
const SCREENS = { phone: 'phone-screen', browser: 'browser-screen' }
const HEAD = { none: '', arrow: '>', open: '>', dot: 'o' }

const quote = text => `"${text.replaceAll('#', '#35;').replaceAll('"', '#quot;').replaceAll('<', '#lt;').replaceAll('>', '#gt;').replaceAll('\n', '<br/>')}"`

function line({ start, end, dashed, label }) {
  // Mermaid only puts a head on the left when there is one on the right too.
  const left = start === 'none' || end === 'none' ? '' : start === 'dot' ? 'o' : '<'
  const right = HEAD[end]
  const body = dashed ? '-.-' : right ? '--' : '---'
  return `${left}${body}${right}${label ? `|${quote(label)}|` : ''}`
}

/** Mermaid that Galley draws in the same hand. It keeps the meaning. Mermaid has no place for positions or custom colours. */
export function toMermaid(graph) {
  const names = new Map(graph.nodes.map((node, i) => [node.id, `n${i + 1}`]))
  const parents = new Map(graph.nodes.map(node => [node.id, parentOf(graph, node)]))
  const write = (level, indent) => graph.nodes.filter(node => parents.get(node.id) === level).flatMap(node => {
    const name = names.get(node.id)
    if (node.kind === 'frame') {
      const inner = write(node.id, `${indent}  `)
      if (inner.length) return [`${indent}subgraph ${name} [${quote(node.label || ' ')}]`, ...inner, `${indent}end`]
    }
    const icon = SCREENS[node.kind] ?? node.icon
    const label = quote(`${icon ? `sketch:${icon} ` : ''}${node.label || ' '}`)
    const [open, close] = BRACKETS[node.kind] ?? BRACKETS.box
    const shape = NAMED[node.kind] ? `${name}@{ shape: ${NAMED[node.kind]}, label: ${label} }` : `${name}${open}${label}${close}`
    const look = node.kind === 'sticky' ? 'note' : node.fill === 'none' ? '' : 'key'
    if (!look) return [indent + shape]
    return NAMED[node.kind] ? [indent + shape, `${indent}class ${name} ${look}`] : [`${indent}${shape}:::${look}`]
  })
  const arrows = graph.edges.map(edge => `  ${names.get(edge.from)} ${line(edge)} ${names.get(edge.to)}`)
  const title = graph.title.replace(/\s+/g, ' ').trim()
  return [`flowchart ${graph.direction}`, ...(title ? [`  accTitle: ${title}`] : []), ...write(null, '  '), ...arrows].join('\n') + '\n'
}
