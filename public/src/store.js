import { newId } from './model.js'

/** A name a person can recognise in the folder. It stays when the title changes, because docs link to it. */
const fileId = ({ title }) => `${title.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40).replace(/-$/, '') || 'graph'}-${newId('').slice(0, 5)}`

const BACKUP = 'galley-graph-unsaved'

async function call(method, path = '', body, more = {}) {
  const response = await fetch(`/api/graphs${path}`, { method, headers: { 'x-galley-graph': '1' }, body: body && JSON.stringify(body), ...more })
  const data = await response.json()
  if (!response.ok) throw Object.assign(new Error(data.problem), { status: response.status })
  return data
}

/** Keeps the graph on screen in its file. `tell` hears "saved", "saving", "failed" or "copied". */
/** `draw` makes the picture that a docs folder keeps. */
export function createStore(tell, draw) {
  let folder = '', isDocs = false
  const backup = () => `${BACKUP}:${folder}`
  const bodyOf = async (graph, version) => ({ graph, version, ...(isDocs ? { svg: await draw(graph) } : {}) })
  const list = async () => {
    const data = await call('GET')
    ;({ folder, isDocs } = data)
    return data
  }
  let file = { id: null, version: null }, kept = null, latest = null, running = null, retry = 0

  async function write() {
    while (kept !== latest) {
      const graph = latest
      const id = file.id ?? fileId(graph)
      tell('saving')
      try {
        const { version } = await call('PUT', `/${id}`, await bodyOf(graph, file.version))
        file = { id, version }
        kept = graph
        localStorage.removeItem(backup())
      } catch (error) {
        if (error.status !== 409) throw error
        // Somebody else changed the file. Theirs stays, and this one becomes a new graph.
        file = { id: null, version: null }
        latest = { ...latest, title: `${latest.title} (copy)`.slice(0, 200) }
        tell('copied', latest)
      }
    }
    tell('saved', null, file.id)
  }
  const keepBackup = () => localStorage.setItem(backup(), JSON.stringify({ ...file, graph: latest }))

  function flush() {
    clearTimeout(retry)
    running ??= write().catch(error => {
      let isBackedUp = true
      try { keepBackup() } catch { isBackedUp = false }
      tell('failed', `${error.status ? error.message : 'Galley Graph is not running. Start it again with npm start.'} ${isBackedUp ? 'Your changes wait in this browser.' : 'Use File, Save a copy.'}`)
      retry = setTimeout(flush, 5000)
      throw error
    }).finally(() => { running = null })
    return running
  }

  return {
    get id() { return file.id },
    get isDocs() { return isDocs },
    list,
    read: id => call('GET', `/${id}`),
    remove: id => call('DELETE', `/${id}`),
    restore: id => call('POST', `/${id}/restore`),
    /** Points the store at another graph. A draft gets its file with the first change. */
    use(graph, { id = null, version = null, isDraft = id === null } = {}) {
      file = { id, version }
      latest = graph
      kept = isDraft || id ? graph : null
    },
    isKept: graph => kept === graph,
    set: graph => { latest = graph },
    flush,
    /** The page is closing, so there is no time to wait for an answer. */
    leave() {
      if (kept === latest) return
      keepBackup()
      // A picture takes too long to draw now. The backup brings the change back next time.
      if (isDocs) return
      call('PUT', `/${file.id ?? fileId(latest)}`, { graph: latest, version: file.version }, { keepalive: true }).catch(() => {})
    },
    /** Brings back changes that never reached the folder. Returns the id of the graph that holds them. */
    async recover() {
      const { graphs } = await list()
      const text = localStorage.getItem(backup())
      if (!text) return null
      const { id, version, graph } = JSON.parse(text)
      const now = id && await call('GET', `/${id}`).catch(error => { if (error.status === 404) return null; throw error })
      const same = graphs.find(other => JSON.stringify(other.graph) === JSON.stringify(graph))
      const home = same?.id ?? (now?.version === version && id ? id : fileId(graph))
      if (!same) await call('PUT', `/${home}`, await bodyOf(graph, home === id ? version : null))
      localStorage.removeItem(backup())
      return home
    }
  }
}
