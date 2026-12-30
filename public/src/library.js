import { wholeSvg } from './draw.js'
import { element } from './panels.js'

const ago = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
function when(time) {
  const minutes = Math.round((time - Date.now()) / 60_000)
  if (minutes > -1) return 'just now'
  if (minutes > -60) return ago.format(minutes, 'minute')
  if (minutes > -1440) return ago.format(Math.round(minutes / 60), 'hour')
  return ago.format(Math.round(minutes / 1440), 'day')
}

/** The window with every graph in the folder. */
export function createLibrary(tools, store, { open, duplicate, create, removed, fail }) {
  const dialog = document.getElementById('library'), list = document.getElementById('graphs')
  const search = document.getElementById('find-graph'), note = document.getElementById('library-note')

  const attempt = work => async () => { try { await work() } catch (error) { fail(error); note.textContent = error.message } }
  const filter = () => {
    const query = search.value.trim().toLowerCase()
    for (const card of list.children) card.hidden = !card.dataset.title.includes(query)
  }
  function card({ id, title, changed, graph }) {
    const name = title.trim() || 'Untitled graph'
    const picture = element('span', { className: 'picture' })
    try {
      picture.innerHTML = wholeSvg(graph, tools)
    } catch (error) {
      // One graph that cannot be drawn must not hide the others.
      console.error(`Could not draw a preview of ${id}.`, error)
    }
    picture.style.background = graph.paper
    const main = element('button', { className: 'open', 'aria-current': String(id === store.id) }, picture,
      element('strong', { textContent: name }), element('small', { textContent: when(changed) }))
    main.onclick = attempt(async () => { await open(id); dialog.close() })
    const copy = element('button', { textContent: 'Duplicate', 'aria-label': `Duplicate ${name}`, onclick: attempt(async () => { await duplicate(graph); dialog.close() }) })
    const remove = element('button', { className: 'danger', textContent: 'Delete', 'aria-label': `Delete ${name}` })
    remove.onclick = attempt(async () => {
      if (id === store.id) await store.flush()
      await store.remove(id)
      if (id === store.id) removed()
      await refresh()
      const undo = element('button', { textContent: 'Undo', onclick: attempt(async () => { await store.restore(id); await refresh() }) })
      note.replaceChildren(`“${name}” is in the trash folder. `, undo)
      undo.focus()
    })
    return element('li', { 'data-title': name.toLowerCase() }, main, element('div', { className: 'pair' }, copy, remove))
  }
  async function refresh() {
    const { folder, graphs, broken } = await store.list()
    list.replaceChildren(...graphs.map(card))
    document.getElementById('library-folder').textContent = folder
    note.textContent = broken.length ? `Could not open ${broken.map(({ file, problem }) => `${file}: ${problem}`).join(' ')}` : graphs.length ? '' : 'No graphs yet. Your first change saves one here.'
    filter()
  }

  search.oninput = filter
  document.getElementById('library-new').onclick = attempt(async () => { await create(); dialog.close() })
  document.getElementById('library-close').onclick = () => dialog.close()
  dialog.onclick = event => { if (event.target === dialog) dialog.close() }
  return attempt(async () => {
    await store.flush().catch(() => {})
    search.value = ''
    await refresh()
    dialog.showModal()
  })
}
