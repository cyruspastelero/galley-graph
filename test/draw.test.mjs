import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { addEdge, addNode, emptyGraph, KINDS, makeNode, PENS } from '../public/src/model.js'
import { membersOf } from '../public/src/geometry.js'
import { drawEdge, drawNode, readIcon, wholeSvg } from '../public/src/draw.js'
import { fitNode, wrap } from '../public/src/lettering.js'
import { toMermaid } from '../public/src/mermaid.js'
import { TEMPLATES } from '../public/src/templates.js'

const measure = (text, size) => text.length * size * .5
const icons = { robot: readIcon(readFileSync(new URL('../public/assets/icons/robot.svg', import.meta.url), 'utf8')) }
const tools = { measure, icons }

test('every shape draws in every pen and fill', () => {
  for (const pen of PENS) for (const kind of Object.keys(KINDS)) for (const fill of ['none', 'pen', 'solid']) {
    const svg = drawNode({ ...emptyGraph(), pen }, makeNode(kind, { fill, label: 'Hi', icon: 'robot' }), tools)
    assert.ok(svg.includes('Hi') && !/NaN|undefined/.test(svg), `${pen} ${kind}`)
  }
})
test('a chosen colour and ink replace the ones in the kit', () => {
  for (const pen of PENS) for (const fill of ['pen', 'solid']) {
    const svg = drawNode({ ...emptyGraph(), pen }, makeNode('box', { fill, color: '#123456', ink: '#654321', icon: 'robot', label: 'x' }), tools)
    assert.ok(svg.includes('#123456') && svg.includes('#654321'), `${pen} ${fill}`)
    assert.ok(!/#173651|#241e29|#383c3b/.test(svg))
  }
})
test('moving a shape does not redraw its wobble', () => {
  const node = makeNode('box', { label: 'Same' })
  assert.equal(drawNode(emptyGraph(), node, tools), drawNode(emptyGraph(), { ...node, x: 900 }, tools))
})
test('a label is escaped everywhere it is written', () => {
  const a = makeNode('box', { label: '<img src=x>' })
  const graph = { ...addNode(emptyGraph(), a), title: '</title><script>' }
  const svg = wholeSvg(graph, tools)
  assert.ok(!svg.includes('<img') && !svg.includes('<script'))
})
test('an arrow has a dashed line, heads at both ends and its label', () => {
  const a = makeNode('box'), b = makeNode('box', { x: 400 })
  const graph = addEdge(addNode(addNode(emptyGraph(), a), b), a.id, b.id, { dashed: true, start: 'dot', end: 'arrow', label: 'Yes' })
  const svg = drawEdge(graph, graph.edges[0], tools)
  assert.ok(svg.includes('stroke-dasharray') && svg.includes('Yes') && !svg.includes('NaN'))
})
test('long text wraps and the shape grows to hold it', () => {
  assert.deepEqual(wrap('one two three', 40, 10, 'f', measure), ['one two', 'three'])
  const node = makeNode('box', { label: 'word '.repeat(60).trim() })
  assert.ok(fitNode(emptyGraph(), node, measure).h > node.h)
})
test('Mermaid keeps shapes, icons, groups, highlights and arrows', () => {
  const frame = makeNode('frame', { x: -20, y: -60, w: 260, h: 260, label: 'Service' })
  const a = makeNode('box', { x: 0, y: 0, icon: 'robot', label: 'Say "hi"', fill: 'pen' }), b = makeNode('diamond', { x: 500, label: 'OK?' })
  const graph = addEdge([frame, a, b].reduce(addNode, emptyGraph()), a.id, b.id, { label: 'Yes', dashed: true })
  const text = toMermaid(graph)
  assert.match(text, /^flowchart LR/)
  assert.match(text, /subgraph n1 \["Service"\]\n\s+n2\["sketch:robot Say #quot;hi#quot;"\]:::key\n\s+end/)
  assert.match(text, /n3\{"OK\?"\}/)
  assert.match(text, /n2 -\.->\|"Yes"\| n3/)
})
test('every template draws and uses icons that exist', () => {
  const names = readdirSync(new URL('../public/assets/icons', import.meta.url))
  for (const { build } of TEMPLATES) {
    const graph = build(measure)
    for (const node of graph.nodes) if (node.icon) assert.ok(names.includes(`${node.icon}.svg`), node.icon)
    assert.ok(!wholeSvg(graph, { measure, icons: Object.fromEntries(names.map(n => [n.replace('.svg', ''), ''])) }).includes('NaN'))
  }
})
test('default ink stays readable on dark paper and on a light fill', () => {
  const dark = { ...emptyGraph(), paper: '#171717' }
  const textInk = svg => svg.match(/<text[^>]*fill="(#[0-9a-f]+)"/)[1]
  for (const pen of PENS) {
    const graph = { ...dark, pen }
    assert.equal(textInk(drawNode(graph, makeNode('box', { label: 'x' }), tools)), '#f2f0ea')
    assert.notEqual(textInk(drawNode(graph, makeNode('box', { label: 'x', fill: 'solid' }), tools)), '#f2f0ea')
    assert.notEqual(textInk(drawNode(graph, makeNode('box', { label: 'x', fill: 'pen' }), tools)), '#f2f0ea')
  }
})
test('the marker sits behind the words when there is an icon above them', () => {
  const svg = drawNode(emptyGraph(), makeNode('box', { label: 'Worker', icon: 'robot', fill: 'pen', h: 90 }), tools)
  const shift = Number(svg.match(/<g transform="translate\(0 ([\d.]+)\)"><path fill="#ffd34b"/)[1])
  assert.ok(shift > 10)
})
test('every template is tidy: nothing overlaps and each group holds only its own steps', () => {
  const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  assert.equal(new Set(TEMPLATES.map(({ name }) => name)).size, TEMPLATES.length)
  for (const { name, build, groups } of TEMPLATES) {
    const graph = build(measure)
    const parts = graph.nodes.filter(node => node.kind !== 'frame'), frames = graph.nodes.filter(node => node.kind === 'frame')
    parts.forEach((a, i) => parts.slice(i + 1).forEach(b => assert.ok(!overlap(a, b), `${name}: ${a.label} and ${b.label}`)))
    frames.forEach((a, i) => frames.slice(i + 1).forEach(b => assert.ok(!overlap(a, b), `${name}: ${a.label} and ${b.label}`)))
    assert.deepEqual(frames.map(frame => [frame.label, membersOf(graph, frame).size]), groups, name)
    for (const part of parts) for (const frame of frames) assert.equal(overlap(part, frame), membersOf(graph, frame).has(part.id), `${name}: ${part.label} in ${frame.label}`)
  }
})
test('an icon name that every object has draws nothing instead of failing', () => {
  for (const icon of ['constructor', 'missing']) {
    const svg = drawNode(emptyGraph(), makeNode('box', { label: 'x', icon }), tools)
    assert.ok(svg.includes('x') && !svg.includes('native code'))
  }
})
