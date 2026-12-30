import { addEdge, emptyGraph, makeNode } from './model.js'
import { boundsOf } from './geometry.js'
import { fitNode } from './lettering.js'
import { tidy } from './layout.js'

// Groups are drawn around their members after a first layout, so a template never needs coordinates.
const template = (name, title, options) => ({ name, groups: (options.groups ?? []).map(([label, keys]) => [label, keys.length]), build: builder(title, options) })

function builder(title, { direction = 'LR', pen = 'fine', parts, links, groups = [] }) {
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

const icon = (name, more = {}) => ({ icon: name, ...more })
const key = { fill: 'pen' }, dashed = { dashed: true }, curve = { route: 'curved', end: 'none' }

export const TEMPLATES = [
  template('Flow', 'How a refund request is handled', {
    parts: [['ask', 'pill', 'Refund request'], ['check', 'box', 'Agent checks', icon('robot')], ['over', 'diamond', 'Over $500?', key],
      ['person', 'box', 'Person approves', icon('person')], ['paid', 'box', 'Paid back'], ['told', 'pill', 'Customer told']],
    links: [['ask', 'check'], ['check', 'over'], ['over', 'person', 'Yes'], ['over', 'paid', 'No'], ['person', 'told'], ['paid', 'told']] }),
  template('Decision tree', 'How to pay a refund', { direction: 'TD', pen: 'brush',
    parts: [['receipt', 'diamond', 'Has receipt?', key], ['card', 'diamond', 'Card used?'], ['order', 'diamond', 'Order ID?'],
      ['toCard', 'box', 'Refund to card'], ['cash', 'box', 'Refund in cash'], ['find', 'box', 'Find the order'], ['proof', 'box', 'Ask for proof']],
    links: [['receipt', 'card', 'Yes'], ['receipt', 'order', 'No'], ['card', 'toCard', 'Yes'], ['card', 'cash', 'No'], ['order', 'find', 'Yes'], ['order', 'proof', 'No']] }),
  template('Mind map', 'Launch ideas', { pen: 'pencil',
    parts: [['idea', 'circle', 'Launch', icon('launch', key)], ['who', 'rounded', 'Who is it for?', icon('team')], ['when', 'rounded', 'When?', icon('calendar')],
      ['cost', 'rounded', 'What does it cost?', icon('money')], ['early', 'text', 'Early users', { w: 110 }], ['new', 'text', 'New customers', { w: 130 }]],
    links: [['idea', 'who'], ['idea', 'when'], ['idea', 'cost'], ['who', 'early'], ['who', 'new']].map(([a, b]) => [a, b, '', curve]) }),
  template('User flow', 'How a person signs up', {
    parts: [['home', 'phone', 'Welcome'], ['form', 'phone', 'Email and password'], ['code', 'phone', 'Enter the code'], ['right', 'diamond', 'Right code?', key], ['done', 'phone', 'Home']],
    links: [['home', 'form', 'Taps Sign up'], ['form', 'code', 'Taps Next'], ['code', 'right'], ['right', 'done', 'Yes']] }),
  template('Web app', 'A web app and its backend', {
    parts: [['web', 'box', 'Frontend', icon('frontend')], ['app', 'box', 'Mobile app', icon('phone')], ['api', 'box', 'Backend API', icon('backend', key)],
      ['data', 'database', 'Postgres'], ['work', 'box', 'Worker', icon('worker')], ['files', 'box', 'File storage', icon('storage')], ['pay', 'cloud', 'Payment service']],
    groups: [['Clients', ['web', 'app']], ['Backend', ['api', 'data', 'work', 'files']]],
    links: [['web', 'api', 'HTTPS'], ['app', 'api'], ['api', 'data'], ['api', 'work', 'Jobs'], ['api', 'files'], ['work', 'pay', '', dashed]] }),
  template('Microservices', 'Services that share events', {
    parts: [['door', 'box', 'API gateway', icon('gateway')], ['orders', 'box', 'Orders', icon('service')], ['users', 'box', 'Users', icon('service')],
      ['bus', 'box', 'Event bus', icon('event-bus', key)], ['stock', 'box', 'Stock', icon('microservice')], ['mail', 'box', 'Email', icon('email')]],
    links: [['door', 'orders'], ['door', 'users'], ['orders', 'bus', 'Order placed', dashed], ['users', 'bus', '', dashed], ['bus', 'stock', '', dashed], ['bus', 'mail', '', dashed]] }),
  template('Google Cloud', 'A service on Google Cloud', {
    parts: [['web', 'box', 'Browser', icon('browser')], ['lb', 'box', 'Load balancer', icon('gcp-load-balancing')], ['run', 'box', 'Cloud Run', icon('gcp-cloud-run', key)],
      ['sql', 'box', 'Cloud SQL', icon('gcp-cloud-sql')], ['topic', 'box', 'Pub/Sub', icon('gcp-pubsub')], ['work', 'box', 'Functions', icon('gcp-functions')], ['data', 'box', 'BigQuery', icon('gcp-bigquery')]],
    groups: [['Google Cloud', ['lb', 'run', 'sql', 'topic', 'work', 'data']]],
    links: [['web', 'lb', 'HTTPS'], ['lb', 'run'], ['run', 'sql'], ['run', 'topic', 'Events', dashed], ['topic', 'work'], ['work', 'data']] }),
  template('CI/CD', 'From a branch to production', {
    parts: [['branch', 'box', 'Branch', icon('git-branch')], ['request', 'box', 'Pull request', icon('pull-request')], ['test', 'box', 'Tests', icon('test')], ['pass', 'diamond', 'All pass?', key],
      ['ship', 'box', 'Deploy', icon('deploy')], ['fix', 'box', 'Fix it', icon('bug')], ['watch', 'box', 'Watch', icon('monitoring')]],
    links: [['branch', 'request'], ['request', 'test'], ['test', 'pass'], ['pass', 'ship', 'Yes'], ['pass', 'fix', 'No'], ['ship', 'watch']] }),
  template('Sign-in', 'How sign-in works', {
    parts: [['person', 'icon', 'Person', icon('person')], ['form', 'browser', 'Sign-in page'], ['auth', 'box', 'Auth service', icon('login')], ['right', 'diamond', 'Password right?', key],
      ['token', 'box', 'Token', icon('token')], ['again', 'box', 'Try again', icon('reject')], ['app', 'browser', 'Dashboard']],
    links: [['person', 'form'], ['form', 'auth'], ['auth', 'right'], ['right', 'token', 'Yes'], ['right', 'again', 'No'], ['token', 'app']] }),
  template('Data pipeline', 'How raw events become reports', {
    parts: [['app', 'box', 'App events', icon('stream')], ['bank', 'box', 'Payment files', icon('file')], ['load', 'box', 'Pipeline', icon('pipeline', key)],
      ['store', 'box', 'Warehouse', icon('data-warehouse')], ['report', 'box', 'Reports', icon('report')], ['alert', 'box', 'Alerts', icon('notification')]],
    links: [['app', 'load', 'Live'], ['bank', 'load', 'Every night', dashed], ['load', 'store'], ['store', 'report'], ['store', 'alert']] })
]
