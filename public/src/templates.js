import { addEdge, emptyGraph, makeNode } from './model.js'
import { boundsOf } from './geometry.js'
import { fitNode } from './lettering.js'
import { tidy } from './layout.js'

// Groups are drawn around their members after a first layout, so a template never needs coordinates.
function template(title, { direction = 'LR', pen = 'fine', parts, links, groups = [] }) {
  return measure => {
    const start = { ...emptyGraph(), title, direction, pen }
    const ids = {}
    const nodes = parts.map(([key, kind, label, more = {}]) => {
      const node = fitNode(start, makeNode(kind, { label, ...more }), measure)
      ids[key] = node.id
      return node
    })
    const linked = links.reduce((graph, [from, to, label = '', more = {}]) => addEdge(graph, ids[from], ids[to], { label, ...more }), { ...start, nodes })
    if (!groups.length) return tidy(linked)
    let offset = 0
    const frames = []
    const placed = new Map(nodes.map(node => [node.id, { ...node, x: -5000 }]))
    for (const [label, keys] of groups) {
      const members = keys.map((key, i) => ({ ...placed.get(ids[key]), x: offset + 40 + i * 260, y: 60 }))
      members.forEach(node => placed.set(node.id, node))
      const box = boundsOf(members)
      frames.push(makeNode('frame', { label, x: offset, y: 0, w: box.w + 80, h: box.h + 100 }))
      offset += box.w + 200
    }
    return tidy({ ...linked, nodes: [...frames, ...placed.values()] })
  }
}

const icon = name => ({ icon: name })
export const TEMPLATES = [
  { name: 'Flow', build: template('How a refund request is handled', {
    parts: [['ask', 'pill', 'Refund request'], ['check', 'box', 'Agent checks', icon('robot')], ['over', 'diamond', 'Over $500?', { fill: 'pen' }],
      ['person', 'box', 'Person approves', icon('person')], ['paid', 'box', 'Paid back'], ['told', 'pill', 'Customer told']],
    links: [['ask', 'check'], ['check', 'over'], ['over', 'person', 'Yes'], ['over', 'paid', 'No'], ['person', 'told'], ['paid', 'told']] }) },
  { name: 'Architecture', build: template('The parts of the service', {
    parts: [['web', 'box', 'Browser', icon('browser')], ['app', 'box', 'Phone', icon('phone')], ['api', 'box', 'API', icon('server')],
      ['data', 'database', 'Database'], ['work', 'box', 'Worker', { ...icon('worker'), fill: 'pen' }], ['pay', 'cloud', 'Payment service']],
    groups: [['Clients', ['web', 'app']], ['Service', ['api', 'data', 'work']]],
    links: [['web', 'api', 'Asks'], ['app', 'api'], ['api', 'data'], ['api', 'work', 'Jobs', { dashed: true }], ['work', 'pay']] }) },
  { name: 'Decision tree', build: template('How to pay a refund', { direction: 'TD', pen: 'brush',
    parts: [['receipt', 'diamond', 'Has receipt?', { fill: 'pen' }], ['card', 'diamond', 'Card used?'], ['order', 'diamond', 'Order ID?'],
      ['toCard', 'box', 'Refund to card'], ['cash', 'box', 'Refund in cash'], ['find', 'box', 'Find the order'], ['proof', 'box', 'Ask for proof']],
    links: [['receipt', 'card', 'Yes'], ['receipt', 'order', 'No'], ['card', 'toCard', 'Yes'], ['card', 'cash', 'No'], ['order', 'find', 'Yes'], ['order', 'proof', 'No']] }) },
  { name: 'Mind map', build: template('Launch ideas', { pen: 'pencil',
    parts: [['idea', 'circle', 'Launch', { ...icon('launch'), fill: 'pen' }], ['who', 'rounded', 'Who is it for?', icon('team')], ['when', 'rounded', 'When?', icon('calendar')],
      ['cost', 'rounded', 'What does it cost?', icon('money')], ['early', 'text', 'Early users', { w: 110 }], ['new', 'text', 'New customers', { w: 130 }]],
    links: [['idea', 'who'], ['idea', 'when'], ['idea', 'cost'], ['who', 'early'], ['who', 'new']].map(([a, b]) => [a, b, '', { route: 'curved', end: 'none' }]) }) }
]
