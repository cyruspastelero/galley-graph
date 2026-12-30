import { spawn } from 'node:child_process'
import { realpathSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ID, LibraryError, openLibrary } from './library.mjs'

const root = fileURLToPath(new URL('./public', import.meta.url))
const MOST_BYTES = 10 * 1024 * 1024
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2'
}

/** Keeps text from a file or an address from steering the terminal. */
export const printable = text => String(text).replace(/\p{Cc}/gu, letter => `\\u${letter.charCodeAt(0).toString(16).padStart(4, '0')}`)

async function bodyOf(request) {
  const parts = []
  let size = 0
  for await (const part of request) {
    size += part.length
    if (size > MOST_BYTES) throw new LibraryError(413, 'This graph is too large to save.')
    parts.push(part)
  }
  try {
    const body = JSON.parse(Buffer.concat(parts).toString('utf8'))
    if (body && typeof body === 'object') return body
  } catch { /* Refused below, like any other body that is not an object. */ }
  throw new LibraryError(400, 'The request is not valid JSON.')
}

async function answer(library, request, path) {
  const [, , , id, action, ...rest] = path.split('/')
  const { method } = request
  if (id === undefined && method === 'GET') return library.list()
  if (id === undefined || !ID.test(id) || rest.length) throw new LibraryError(404, 'Not found.')
  if (action === 'restore' && method === 'POST') return library.restore(id)
  if (action !== undefined) throw new LibraryError(404, 'Not found.')
  if (method === 'GET') return library.read(id)
  if (method === 'DELETE') return library.remove(id)
  if (method !== 'PUT') throw new LibraryError(405, 'That is not supported.')
  const { graph, version, svg } = await bodyOf(request)
  return library.save(id, graph, version ?? null, svg)
}

export function createApp(place) {
  const library = openLibrary(place)
  return createServer(async (request, response) => {
    const send = (status, body, type = 'text/plain; charset=utf-8') =>
      response.writeHead(status, { 'content-type': type, 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' }).end(body)
    const sendJson = (status, value) => send(status, JSON.stringify(value), 'application/json')
    let path
    try {
      path = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname)
    } catch {
      return send(400, 'Bad address.')
    }
    // These could also change what the terminal shows when an error is printed.
    if (/\p{Cc}/u.test(path)) return send(400, 'Bad address.')
    try {
      if (path === '/api/graphs' || path.startsWith('/api/graphs/')) {
        // Another website can send requests here, but it cannot set this header or this host.
        const isOurs = /^(127\.0\.0\.1|localhost):\d+$/.test(request.headers.host ?? '') && request.headers['x-galley-graph'] === '1'
        return isOurs ? sendJson(200, await answer(library, request, path)) : sendJson(403, { problem: 'Open Galley Graph in its own tab.' })
      }
      if (request.method !== 'GET') return send(405, 'Only GET is supported.')
      const file = normalize(join(root, path === '/' ? 'index.html' : path))
      if (!file.startsWith(root + sep) || !types[extname(file)]) return send(404, 'Not found.')
      send(200, await readFile(file), types[extname(file)])
    } catch (error) {
      if (error instanceof LibraryError) return sendJson(error.status, { problem: error.message })
      if (error.code === 'ENOENT' || error.code === 'EISDIR') return send(404, 'Not found.')
      console.error(printable(`${request.method} ${path} failed: ${error.message}`))
      sendJson(500, { problem: 'Galley Graph could not use its folder. The terminal shows why.' })
    }
  })
}

function start() {
  const port = Number(process.env.PORT ?? 4480)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`PORT must be a number from 1 to 65535, not "${process.env.PORT}".`)
  const [docs, ...rest] = process.argv.slice(2).filter(word => !word.startsWith('--'))
  if (rest.length) throw new Error('Name one docs folder. Put quotes around it if its name has spaces.')
  if (docs && !statSync(docs, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`There is no folder "${docs}".`)
  const folder = resolve(docs || process.env.GRAPHS_DIR || fileURLToPath(new URL('./graphs', import.meta.url)))
  const server = createApp({ folder, isDocs: Boolean(docs) })
  server.on('error', error => {
    console.error(error.code === 'EADDRINUSE' ? `Port ${port} is busy. Galley Graph may already be open at http://127.0.0.1:${port}. Or run: PORT=4481 npm start` : error.message)
    process.exitCode = 1
  })
  server.listen(port, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${port}`
    console.log(`Galley Graph is open at ${url}. Graphs are kept in ${docs ? join(folder, 'assets') : folder}. Press Ctrl+C to stop.`)
    if (!process.argv.includes('--open')) return
    const command = { darwin: 'open', win32: 'explorer' }[process.platform] ?? 'xdg-open'
    spawn(command, [url], { stdio: 'ignore' }).on('error', error => console.error(`Could not open a browser: ${error.message}`))
  })
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    start()
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
