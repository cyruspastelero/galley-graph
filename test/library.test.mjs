import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp, printable } from '../server.mjs'
import { emptyGraph } from '../public/src/model.js'

async function open(t) {
  const folder = await mkdtemp(join(tmpdir(), 'graphs-'))
  const server = createApp(folder)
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
