import test from 'node:test'
import assert from 'node:assert/strict'
import { addEdge, addNode, copyParts, createHistory, emptyGraph, makeNode, parseGraph, pasteParts, removeParts } from '../public/src/model.js'

const pair = () => {
  const a = makeNode('box', { x: 0, y: 0, label: 'A' }), b = makeNode('box', { x: 300, y: 0, label: 'B' })
  return { a, b, graph: addEdge(addNode(addNode(emptyGraph(), a), b), a.id, b.id) }
}

test('a saved graph opens exactly as it was', () => {
  const { graph } = pair()
  assert.deepEqual(parseGraph(JSON.stringify(graph)), graph)
})
test('deleting a node also deletes its arrows', () => {
  const { graph, a } = pair()
  const next = removeParts(graph, new Set([a.id]))
  assert.equal(next.nodes.length, 1)
  assert.equal(next.edges.length, 0)
  assert.equal(graph.edges.length, 1)
})
test('a file that is not a graph is refused with a reason', () => {
  assert.throws(() => parseGraph('nope'), /not valid JSON/)
  assert.throws(() => parseGraph('{"nodes":1}'), /not a Galley Graph file/)
  const { graph } = pair()
  assert.throws(() => parseGraph(JSON.stringify({ ...graph, version: 2 })), /version/)
})
test('a file cannot smuggle markup in through a colour, an icon or an id', () => {
  const { graph } = pair()
  for (const bad of [{ color: '"/><script>' }, { ink: 'red' }, { icon: '../x' }, { id: '"><b>' }, { kind: 'constructor' }, { w: 1e9 }]) {
    const nodes = [{ ...graph.nodes[0], ...bad }, graph.nodes[1]]
    assert.throws(() => parseGraph(JSON.stringify({ ...graph, nodes, edges: [] })), /Node 1/)
  }
})
test('an arrow that points at nothing is refused', () => {
  const { graph } = pair()
  assert.throws(() => parseGraph(JSON.stringify({ ...graph, nodes: [graph.nodes[0]] })), /Arrow 1/)
})
test('pasting makes new parts and keeps the arrows between them', () => {
  const { graph, a, b } = pair()
  const { graph: next, ids } = pasteParts(graph, copyParts(graph, new Set([a.id, b.id])))
  assert.equal(next.nodes.length, 4)
  assert.equal(next.edges.length, 2)
  assert.equal(new Set(next.nodes.map(n => n.id)).size, 4)
  assert.ok(ids.has(next.edges[1].from) && ids.has(next.edges[1].to))
})
test('one drag is one undo, and a new change clears redo', () => {
  const history = createHistory('start')
  history.change('drag 1', 'drag'); history.change('drag 2', 'drag'); history.settle()
  history.change('drag 3', 'drag'); history.settle()
  assert.equal(history.undo(), 'drag 2')
  assert.equal(history.undo(), 'start')
  assert.equal(history.undo(), 'start')
  assert.equal(history.redo(), 'drag 2')
  history.change('other')
  assert.equal(history.canRedo(), false)
})
