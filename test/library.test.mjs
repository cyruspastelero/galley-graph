import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isOurPicture } from '../picture.mjs'
import { readIcon, wholeSvg } from '../public/src/draw.js'
import { TEMPLATES } from '../public/src/templates.js'
import { createApp, printable } from '../server.mjs'
import { KINDS, emptyGraph, makeNode } from '../public/src/model.js'

async function open(t, { isDocs = false, folder } = {}) {
  folder ??= await mkdtemp(join(tmpdir(), 'graphs-'))
  const server = createApp({ folder, isDocs })
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  t.after(() => server.close())
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (method, path, body, headers = {}) => {
    const response = await fetch(base + path, { method, body: body && JSON.stringify(body), headers: { 'x-galley-graph': '1', ...headers } })
    return { status: response.status, data: await response.json().catch(() => null) }
  }
  return { folder, call, base }
}
const graph = title => ({ ...emptyGraph(), title })

test('every saved graph is a readable file and shows in the list, newest first', async t => {
  const { folder, call } = await open(t)
  await call('PUT', '/api/graphs/gaaa', { graph: graph('First'), version: null })
  await new Promise(done => setTimeout(done, 15))
  await call('PUT', '/api/graphs/gbbb', { graph: graph('Second'), version: null })
  const { data } = await call('GET', '/api/graphs')
  assert.deepEqual(data.graphs.map(g => g.title), ['Second', 'First'])
  assert.equal(JSON.parse(await readFile(join(folder, 'gaaa.graph.json'), 'utf8')).title, 'First')
  assert.equal((await call('GET', '/api/graphs/gaaa')).data.graph.title, 'First')
})
test('a save from an old tab never overwrites a newer one', async t => {
  const { call } = await open(t)
  const one = await call('PUT', '/api/graphs/gaaa', { graph: graph('One'), version: null })
  const two = await call('PUT', '/api/graphs/gaaa', { graph: graph('Two'), version: one.data.version })
  assert.equal(two.status, 200)
  assert.equal((await call('PUT', '/api/graphs/gaaa', { graph: graph('Old tab'), version: one.data.version })).status, 409)
  assert.equal((await call('GET', '/api/graphs/gaaa')).data.graph.title, 'Two')
})
test('two saves at the same moment cannot both win', async t => {
  const { call } = await open(t)
  const { data } = await call('PUT', '/api/graphs/gaaa', { graph: graph('One'), version: null })
  const results = await Promise.all(['A', 'B'].map(name => call('PUT', '/api/graphs/gaaa', { graph: graph(name), version: data.version })))
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409])
})
test('a deleted graph goes to the trash folder and can be put back', async t => {
  const { folder, call } = await open(t)
  await call('PUT', '/api/graphs/gaaa', { graph: graph('Keep me'), version: null })
  await call('DELETE', '/api/graphs/gaaa')
  assert.equal((await call('GET', '/api/graphs')).data.graphs.length, 0)
  assert.equal((await readdir(join(folder, 'trash'))).length, 1)
  assert.equal((await call('POST', '/api/graphs/gaaa/restore')).status, 200)
  assert.equal((await call('GET', '/api/graphs/gaaa')).data.graph.title, 'Keep me')
})
test('a broken file is listed with its problem and hides no other graph', async t => {
  const { folder, call } = await open(t)
  await writeFile(join(folder, 'gbad.graph.json'), '{')
  await call('PUT', '/api/graphs/gaaa', { graph: graph('Good'), version: null })
  const { data } = await call('GET', '/api/graphs')
  assert.equal(data.graphs.length, 1)
  assert.match(data.broken[0].problem, /not valid JSON/)
})
test('another website cannot read or change the graphs', async t => {
  const { call, base } = await open(t)
  assert.equal((await call('PUT', '/api/graphs/gaaa', { graph: graph('x'), version: null }, { 'x-galley-graph': '' })).status, 403)
  assert.equal((await call('GET', '/api/graphs', null, { 'x-galley-graph': '' })).status, 403)
  const { request } = await import('node:http')
  const status = await new Promise(done => request(`${base}/api/graphs`, { headers: { host: 'evil.example', 'x-galley-graph': '1' } }, r => { r.resume(); done(r.statusCode) }).end())
  assert.equal(status, 403)
})
test('a name cannot lead out of the folder and a wrong graph is refused', async t => {
  const { call } = await open(t)
  assert.equal((await call('GET', '/api/graphs/..%2f..%2fpackage')).status, 404)
  const { status, data } = await call('PUT', '/api/graphs/gaaa', { graph: { nodes: [] }, version: null })
  assert.equal(status, 400)
  assert.match(data.problem, /not a Galley Graph file/)
})
test('an address with control characters is refused before it reaches a file or the terminal', async t => {
  const { base } = await open(t)
  for (const path of ['/%1b%5b2J.js', '/%00.js', '/a%0Ab.js', '/%C2%9b2J.js']) assert.equal((await fetch(base + path)).status, 400, path)
})
test('opening a broken file says what is wrong and prints nothing from it', async t => {
  const { folder, call } = await open(t)
  const printed = t.mock.method(console, 'error', () => {})
  await writeFile(join(folder, 'gbad.graph.json'), JSON.stringify({ version: '\u001b[2J\u009b2J', nodes: [], edges: [] }))
  const { status, data } = await call('GET', '/api/graphs/gbad')
  assert.equal(status, 422)
  assert.match(data.problem, /version/)
  assert.ok(!/\p{Cc}/u.test(data.problem))
  assert.equal(printed.mock.callCount(), 0)
})
test('text for the terminal has its control characters written out', () => {
  assert.equal(printable('a\u001b[2J\u009b\u007f\nb'), 'a\\u001b[2J\\u009b\\u007f\\u000ab')
})

const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><title>x</title></svg>'
test('in a docs folder a graph is a picture that can be opened and changed again', async t => {
  const { folder, call } = await open(t, { isDocs: true })
  const tricky = graph('A < B & "C" </metadata> ]]>')
  const saved = await call('PUT', '/api/graphs/order-flow-ab12', { graph: tricky, svg, version: null })
  assert.equal(saved.status, 200)
  const text = await readFile(join(folder, 'assets/order-flow-ab12.graph.svg'), 'utf8')
  assert.ok(text.startsWith('<svg ') && text.trimEnd().endsWith('</svg>') && text.match(/<\/metadata>/g).length === 1)
  assert.deepEqual((await call('GET', '/api/graphs/order-flow-ab12')).data.graph, tricky)
  assert.equal((await call('GET', '/api/graphs')).data.graphs[0].title, tricky.title)
})
test('a docs folder keeps deleted graphs out of the docs and out of Git', async t => {
  const { folder, call } = await open(t, { isDocs: true })
  await call('PUT', '/api/graphs/a1', { graph: graph('x'), svg, version: null })
  await call('DELETE', '/api/graphs/a1')
  assert.deepEqual(await readdir(join(folder, 'assets')), [])
  assert.equal(await readFile(join(folder, '.galley-graph/.gitignore'), 'utf8'), '*\n')
  assert.equal((await call('POST', '/api/graphs/a1/restore')).status, 200)
})
test('a docs folder without a picture, or with a script in it, is refused', async t => {
  const { call } = await open(t, { isDocs: true })
  for (const bad of [undefined, '<p>', svg.replace('<title>', '<script>1</script><title>')]) {
    assert.equal((await call('PUT', '/api/graphs/a1', { graph: graph('x'), svg: bad, version: null })).status, 400)
  }
})
test('a picture that is not one of ours is left alone', async t => {
  const { folder, call } = await open(t, { isDocs: true })
  await mkdir(join(folder, 'assets'))
  await writeFile(join(folder, 'assets/logo.svg'), svg)
  await writeFile(join(folder, 'assets/other.graph.svg'), svg)
  const { data } = await call('GET', '/api/graphs')
  assert.equal(data.graphs.length, 0)
  assert.equal(data.broken.length, 1)
  assert.equal((await call('PUT', '/api/graphs/other', { graph: graph('x'), svg, version: null })).status, 409)
})
test('links in a docs folder cannot make the app read or write outside it', async t => {
  const outside = await mkdtemp(join(tmpdir(), 'outside-'))
  const { folder, call } = await open(t, { isDocs: true })
  await call('PUT', '/api/graphs/mine', { graph: graph('x'), svg, version: null })
  await writeFile(join(outside, 'secret'), 'secret')
  await symlink(join(outside, 'secret'), join(folder, 'assets/linked.graph.svg'))
  const { data } = await call('GET', '/api/graphs')
  assert.deepEqual([data.graphs.length, data.broken.length], [1, 1])
  assert.match(data.broken[0].problem, /link/)
  const second = await open(t, { isDocs: true })
  await symlink(outside, join(second.folder, 'assets'))
  assert.equal((await second.call('PUT', '/api/graphs/a1', { graph: graph('x'), svg, version: null })).status, 403)
  assert.deepEqual(await readdir(outside), ['secret'])
})

test('only the tags and attributes Graph draws can be saved in a picture', async t => {
  const { call } = await open(t, { isDocs: true })
  const body = inner => `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">${inner}</svg>`
  const bad = ['<g onclick="x()"></g>', '<image href="http://x.test/a.png"/>', '<a href="javascript:x()"></a>', '<x:script xmlns:x="http://www.w3.org/2000/svg">x</x:script>',
    '<style>@import "http://x.test"</style>', '<rect fill="url(http://x.test)"/>', '<g style="background:url(http://x.test)"></g>', '<g>', '</g>', '<animate attributeName="href"/>', '<!-- -->', '&x;', '<rect fill=red />']
  for (const inner of bad) assert.equal((await call('PUT', '/api/graphs/a1', { graph: graph('x'), svg: body(inner), version: null })).status, 400, inner)
  for (const whole of [`${svg}<script>1</script>`, svg.replace('<svg ', '<svg onload="x()" ')]) assert.equal((await call('PUT', '/api/graphs/a1', { graph: graph('x'), svg: whole, version: null })).status, 400, whole)
})
test('every shape, icon and template Graph draws can be saved in a docs folder', async () => {
  const folder = new URL('../public/assets/icons/', import.meta.url)
  const icons = {}
  for (const name of (await readdir(folder)).filter(name => name.endsWith('.svg'))) icons[name.slice(0, -4)] = readIcon(await readFile(new URL(name, folder), 'utf8'))
  const measure = (text, size) => text.length * size * 0.5
  const all = { ...emptyGraph(), title: 'A & <b> "c"', nodes: [...Object.keys(icons).map(icon => makeNode('box', { label: 'a & <b> "c" \'d\'', icon })), ...Object.keys(KINDS).map(kind => makeNode(kind, { label: 'x' }))] }
  const style = '@font-face{font-family:"Patrick Hand";src:url(data:font/woff2;base64,AAAA+/==)}'
  for (const one of [all, ...TEMPLATES.map(({ build }) => build(measure))]) for (const pen of ['fine', 'brush', 'pencil']) assert.ok(isOurPicture(wholeSvg({ ...one, pen }, { measure, icons }, { style })), `${one.title} ${pen}`)
})
test('a folder that became a link to somewhere else is not read, changed or emptied', async t => {
  const outside = await mkdtemp(join(tmpdir(), 'outside-'))
  const other = await open(t, { isDocs: true })
  await other.call('PUT', '/api/graphs/a1', { graph: graph('private'), svg, version: null })
  await other.call('PUT', '/api/graphs/a2', { graph: graph('private'), svg, version: null })
  await other.call('DELETE', '/api/graphs/a2')
  const linked = await open(t, { isDocs: true })
  await symlink(join(other.folder, 'assets'), join(linked.folder, 'assets'))
  assert.equal((await linked.call('GET', '/api/graphs/a1')).status, 403)
  assert.equal((await linked.call('DELETE', '/api/graphs/a1')).status, 403)
  const trash = await open(t, { isDocs: true })
  await symlink(join(other.folder, '.galley-graph'), join(trash.folder, '.galley-graph'))
  assert.equal((await trash.call('POST', '/api/graphs/a2/restore')).status, 403)
  const entry = await open(t, { isDocs: true })
  await mkdir(join(entry.folder, '.galley-graph/trash'), { recursive: true })
  await symlink(join(other.folder, 'assets/a1.graph.svg'), join(entry.folder, '.galley-graph/trash/a1.graph.svg'))
  assert.equal((await entry.call('POST', '/api/graphs/a1/restore')).status, 403)
  assert.deepEqual(await readdir(join(other.folder, 'assets')), ['a1.graph.svg'])
})
