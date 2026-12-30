import { newId } from './model.js'

const BACKUP = 'galley-graph-unsaved'

async function call(method, path = '', body, more = {}) {
  const response = await fetch(`/api/graphs${path}`, { method, headers: { 'x-galley-graph': '1' }, body: body && JSON.stringify(body), ...more })
  const data = await response.json()
  if (!response.ok) throw Object.assign(new Error(data.problem), { status: response.status })
  return data
}

/** Keeps the graph on screen in its file. `tell` hears "saved", "saving", "failed" or "copied". */
export function createStore(tell) {
  let file = { id: null, version: null }, kept = null, latest = null, running = null, retry = 0

  async function write() {
    while (kept !== latest) {
      const graph = latest
      const id = file.id ?? newId('g')
      tell('saving')
      try {
        const { version } = await call('PUT', `/${id}`, { graph, version: file.version })
        file = { id, version }
        kept = graph
        localStorage.removeItem(BACKUP)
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
  const keepBackup = () => localStorage.setItem(BACKUP, JSON.stringify({ ...file, graph: latest }))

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
    list: () => call('GET'),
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
      call('PUT', `/${file.id ?? newId('g')}`, { graph: latest, version: file.version }, { keepalive: true }).catch(() => {})
    },
    /** Brings back changes that never reached the folder. Returns the id of the graph that holds them. */
    async recover() {
      const text = localStorage.getItem(BACKUP)
      if (!text) return null
      const { id, version, graph } = JSON.parse(text)
      const now = id && await call('GET', `/${id}`).catch(error => { if (error.status === 404) return null; throw error })
      const { graphs } = await call('GET')
      const same = graphs.find(other => JSON.stringify(other.graph) === JSON.stringify(graph))
      const home = same?.id ?? (now?.version === version && id ? id : newId('g'))
      if (!same) await call('PUT', `/${home}`, { graph, version: home === id ? version : null })
      localStorage.removeItem(BACKUP)
      return home
    }
  }
}
