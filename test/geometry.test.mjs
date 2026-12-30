import test from 'node:test'
import assert from 'node:assert/strict'
import { addEdge, addNode, emptyGraph, makeNode } from '../public/src/model.js'
import { edgePoints, graphBounds, inside, membersOf } from '../public/src/geometry.js'
import { tidy } from '../public/src/layout.js'

const build = (nodes, links) => links.reduce((g, [a, b]) => addEdge(g, a, b), nodes.reduce(addNode, emptyGraph()))
const box = (id, x = 0, y = 0, more = {}) => ({ ...makeNode('box', { x, y }), id, ...more })
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

test('an arrow touches the outline of both shapes', () => {
  for (const kind of ['box', 'circle', 'diamond']) for (const route of ['straight', 'elbow', 'curved']) {
    const a = { ...makeNode(kind, { x: 0, y: 0 }), id: 'a' }, b = { ...makeNode(kind, { x: 400, y: 170 }), id: 'b' }
    const graph = build([a, b], [['a', 'b']])
    const points = edgePoints(graph, { ...graph.edges[0], route })
    for (const [node, p] of [[a, points[0]], [b, points.at(-1)]]) {
      const c = [node.x + node.w / 2, node.y + node.h / 2]
      const nudge = f => [c[0] + (p[0] - c[0]) * f, c[1] + (p[1] - c[1]) * f]
      assert.ok(inside(node, nudge(.96)) && !inside(node, nudge(1.04)), `${kind} ${route}`)
    }
  }
})
test('elbow arrows only run across or down, whichever sides they use', () => {
  const sides = ['top', 'right', 'bottom', 'left']
  for (const [x, y] of [[300, 200], [-300, 200], [300, -200], [0, 300]]) for (const fromSide of sides) for (const toSide of sides) {
    const graph = build([box('a'), box('b', x, y)], [['a', 'b']])
    const points = edgePoints(graph, { ...graph.edges[0], route: 'elbow', fromSide, toSide })
    points.slice(1).forEach((p, i) => assert.ok(Math.abs(p[0] - points[i][0]) < .1 || Math.abs(p[1] - points[i][1]) < .1, `${fromSide} ${toSide}`))
  }
})
test('arrows in both directions do not lie on top of each other', () => {
  const graph = build([box('a'), box('b', 300)], [['a', 'b'], ['b', 'a']])
  const [one, two] = graph.edges.map(edge => edgePoints(graph, { ...edge, route: 'straight' }))
  assert.ok(Math.abs(one[0][1] - two[0][1]) > 10)
})
test('an arrow back to the same shape is drawn as a loop', () => {
  const graph = build([box('a')], [['a', 'a']])
  assert.ok(edgePoints(graph, graph.edges[0]).length > 3)
})
test('tidy puts steps in order without overlaps, even with a loop', () => {
  const graph = build(['a', 'b', 'c', 'd'].map(id => box(id)), [['a', 'b'], ['a', 'c'], ['b', 'd'], ['c', 'd'], ['d', 'a']])
  for (const [direction, axis] of [['LR', 'x'], ['TD', 'y']]) {
    const at = Object.fromEntries(tidy(graph, direction).nodes.map(n => [n.id, n]))
    assert.ok(at.a[axis] < at.b[axis] && at.b[axis] < at.d[axis])
    const all = Object.values(at)
    all.forEach((a, i) => all.slice(i + 1).forEach(b => assert.ok(!overlap(a, b))))
  }
})
test('tidy keeps a group around its own steps only', () => {
  const frame = { ...makeNode('frame', { x: -20, y: -50, w: 600, h: 200 }), id: 'f' }
  const graph = build([frame, box('a'), box('b', 300), box('c', 900)], [['a', 'b'], ['b', 'c']])
  const next = tidy(graph, 'LR')
  assert.deepEqual([...membersOf(next, next.nodes.find(n => n.id === 'f'))].sort(), ['a', 'b'])
})
test('the bounds of an empty graph are still a usable page', () => {
  const { w, h } = graphBounds(emptyGraph())
  assert.ok(w > 0 && h > 0)
})
test('arrows follow the direction of the graph when there is room', () => {
  const nodes = [box('a'), box('b', 230, 300)]
  const leaves = direction => { const graph = { ...build(nodes, [['a', 'b']]), direction }; return edgePoints(graph, graph.edges[0])[0] }
  assert.ok(Math.abs(leaves('LR')[0] - 160) < 1)
  assert.ok(Math.abs(leaves('TD')[1] - 70) < 1)
})
