import { listen, openWriter, snap } from './canvas.js'
import { readIcon } from './draw.js'
import { copyPng, svgText, saveFile, savePng, saveSvg } from './files.js'
import { edgePoints, graphBounds, middleOf, nodeById } from './geometry.js'
import { tidy } from './layout.js'
import { createLibrary } from './library.js'
import { fitNode } from './lettering.js'
import { toMermaid } from './mermaid.js'
import { addEdge, addNode, copyParts, createHistory, emptyGraph, FONTS, KINDS, makeNode, parseGraph, pasteParts, patchEdges, patchNodes, removeParts } from './model.js'
import { drawInspector, drawPalette, element } from './panels.js'
import { createStore } from './store.js'
import { TEMPLATES } from './templates.js'
import { createView } from './view.js'

const $ = id => document.getElementById(id)
const canvas = $('canvas')
const pen = document.createElement('canvas').getContext('2d')
const measure = (text, size, font) => {
  pen.font = `${size}px "${font}"`
  return pen.measureText(text).width
}

async function load(url) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Could not load ${url} (${response.status}).`)
  return response
}

async function start() {
  const [catalogue] = await Promise.all([load('/assets/icons/index.json').then(r => r.json()), ...FONTS.map(font => document.fonts.load(`20px "${font}"`))])
  const icons = Object.fromEntries(await Promise.all(Object.keys(catalogue).map(async name => [name, readIcon(await (await load(`/assets/icons/${name}.svg`)).text())])))
  await run({ measure, icons, catalogue })
}

async function run(tools) {
  let history = createHistory(emptyGraph())
  const render = createView(tools)
  let selection = new Set(), view = { x: 0, y: 0, k: 1 }, mode = { kind: 'idle' }, clipboard = null
  let writing = null, isSettled = true, frame = 0, saveTimer = 0, toastTimer = 0

  function say(text, isBad = false) {
    const toast = $('toast')
    Object.assign(toast, { textContent: text, hidden: false, className: `toast${isBad ? ' bad' : ''}` })
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => { toast.hidden = true }, isBad ? 9000 : 2500)
  }
  const store = createStore((state, detail, id) => {
    $('saved').textContent = { saving: 'Saving…', saved: 'Saved', failed: 'Not saved', copied: 'Saving…' }[state]
    if (state === 'failed') say(detail, true)
    if (state === 'saved') window.history.replaceState(null, '', `#${id}`)
    if (state === 'copied') {
      history.change({ ...history.present, title: detail.title })
      draw()
      say('This graph changed in another tab. Your version is now a copy.')
    }
  }, graph => svgText(graph, tools))
  store.use(history.present)
  // A failure is already on screen, and the store tries again by itself.
  const save = () => { clearTimeout(saveTimer); store.set(history.present); return store.flush().catch(() => {}) }
  /** Puts another graph on screen. The one before it is saved first. */
  async function show(graph, file) {
    app.finishWriting()
    clearTimeout(saveTimer)
    store.set(history.present)
    await store.flush()
    history = createHistory(graph)
    store.use(graph, file)
    selection = new Set()
    isSettled = true
    $('saved').textContent = ''
    window.history.replaceState(null, '', file?.id ? `#${file.id}` : location.pathname)
    app.fit()
    if (!store.isKept(graph)) await save()
  }
  const openGraph = async id => {
    app.finishWriting()
    await save()
    const { graph, version } = await store.read(id)
    await show(graph, { id, version })
  }
  const addGraph = graph => show(graph, { isDraft: false })
  function draw() {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      const graph = history.present
      render({ graph, selection, view, mode })
      if (mode.kind === 'idle') drawInspector($('inspector'), graph, selection, tools, act)
      if (document.activeElement !== $('title')) $('title').value = graph.title
      $('undo').disabled = !history.canUndo()
      $('redo').disabled = !history.canRedo()
      store.set(graph)
      if (!store.isKept(graph)) { clearTimeout(saveTimer); saveTimer = setTimeout(save, 300) }
    })
  }

  const app = {
    get state() { return { graph: history.present, selection, view, mode } },
    change(graph, merge = null) { history.change(graph, merge); isSettled = merge === null; draw() },
    settle() { history.settle(); isSettled = true; draw() },
    select(ids) { selection = new Set(ids); draw() },
    setMode(next) { mode = next; draw() },
    setView(next) { view = next; draw() },
    zoom(factor, [x, y] = [canvas.clientWidth / 2, canvas.clientHeight / 2]) {
      const k = Math.max(.1, Math.min(4, view.k * factor)), by = k / view.k
      app.setView({ k, x: x - (x - view.x) * by, y: y - (y - view.y) * by })
    },
    fit() {
      const box = graphBounds(history.present), w = canvas.clientWidth, h = canvas.clientHeight
      const k = Math.max(.1, Math.min(history.present.nodes.length ? 1.25 : 1, (w - 100) / box.w, (h - 120) / box.h))
      app.setView({ k, x: (w - box.w * k) / 2 - box.x * k, y: (h - box.h * k) / 2 - box.y * k })
    },
    finishWriting() { writing?.() },
    write(id) {
      app.finishWriting()
      const { present: graph } = history
      const node = nodeById(graph, id), part = node ?? graph.edges.find(edge => edge.id === id)
      if (!part) return
      app.select([id])
      writing = openWriter(app.state, part, node ? null : middleOf(edgePoints(graph, part)), label => {
        writing = null
        if (label !== part.label) (node ? changeNodes : changeEdges)(new Set([id]), { label })
        canvas.focus({ preventScroll: true })
      })
    },
    addAt({ kind, ...more }, [x, y], isWriting = false) {
      const { w, h } = KINDS[kind]
      const node = makeNode(kind, { x: snap(x - w / 2), y: snap(y - h / 2), ...more })
      app.change(addNode(history.present, node))
      app.select([node.id])
      if (isWriting) app.write(node.id)
    },
    join(from, to) {
      const graph = addEdge(history.present, from, to)
      app.change(graph)
      app.select([graph.edges.at(-1).id])
    },
    grow(id, side, to) {
      const { present: graph } = history, from = nodeById(graph, id), { w, h } = KINDS.box
      const [dx, dy] = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] }[side]
      const center = to ?? [from.x + from.w / 2 + dx * (from.w / 2 + 90 + w / 2), from.y + from.h / 2 + dy * (from.h / 2 + 80 + h / 2)]
      let spot = { x: Math.round(center[0] - w / 2), y: Math.round(center[1] - h / 2), w, h }
      const isTaken = box => graph.nodes.some(node => node.kind !== 'frame' && box.x < node.x + node.w + 10 && node.x < box.x + w + 10 && box.y < node.y + node.h + 10 && node.y < box.y + h + 10)
      while (!to && isTaken(spot)) spot = dx ? { ...spot, y: spot.y + h + 40 } : { ...spot, x: spot.x + w + 40 }
      const node = makeNode('box', { ...spot, ink: from.ink, size: from.size })
      app.change(addEdge(addNode(graph, node), id, node.id))
      app.write(node.id)
    }
  }

  const refit = graph => ({ ...graph, nodes: graph.nodes.map(node => fitNode(graph, node, measure)) })
  function changeNodes(ids, patch, merge = null) {
    const graph = patchNodes(history.present, ids, patch)
    app.change(patchNodes(graph, ids, node => fitNode(graph, node, measure)), merge)
  }
  const changeEdges = (ids, patch, merge = null) => app.change(patchEdges(history.present, ids, patch), merge)
  function paste(parts) {
    const { graph, ids } = pasteParts(history.present, parts)
    app.change(graph)
    app.select(ids)
  }
  function step(graph) {
    selection = new Set([...selection].filter(id => [...graph.nodes, ...graph.edges].some(part => part.id === id)))
    isSettled = true
    draw()
  }
  const act = {
    isSettled: () => isSettled,
    graph(patch, merge = null) { app.change(refit({ ...history.present, ...patch }), merge) },
    nodes: (patch, merge) => changeNodes(selection, patch, merge),
    edges: (patch, merge) => changeEdges(selection, patch, merge),
    start: build => attempt(() => addGraph(build(measure)))(),
    remove() { app.change(removeParts(history.present, selection)); app.select([]); canvas.focus() },
    duplicate() { const parts = copyParts(history.present, selection); if (parts.nodes.length) paste(parts) }
  }

  const attempt = (work, done) => async () => {
    try { await work(); if (done) say(done) } catch (error) { say(error.message, true) }
  }
  const arrange = direction => () => { app.change(tidy(history.present, direction)); app.fit() }
  const buttons = {
    undo: () => step(history.undo()), redo: () => step(history.redo()),
    'tidy-lr': arrange('LR'), 'tidy-td': arrange('TD'),
    'zoom-in': () => app.zoom(1.2), 'zoom-out': () => app.zoom(1 / 1.2), 'zoom-reset': () => app.zoom(1 / view.k), fit: app.fit,
    new: attempt(() => show(emptyGraph())),
    'graphs-open': createLibrary(tools, store, {
      open: openGraph, create: () => show(emptyGraph()), fail: error => say(error.message, true),
      duplicate: graph => addGraph({ ...graph, title: `${graph.title} (copy)`.slice(0, 200) }),
      removed() { const graph = emptyGraph(); history = createHistory(graph); store.use(graph); selection = new Set(); window.history.replaceState(null, '', location.pathname); app.fit() }
    }),
    open: () => $('file').click(), save: () => saveFile(history.present),
    png: attempt(() => savePng(history.present, tools)), svg: attempt(() => saveSvg(history.present, tools)),
    'copy-png': attempt(() => copyPng(history.present, tools), 'Picture copied.'),
    'doc-link': attempt(async () => {
      await save()
      if (!store.id) throw new Error('Change something first, so the graph has a file to link to.')
      const name = history.present.title.replace(/[\\[\]\n]/g, ' ').trim() || 'Graph'
      await navigator.clipboard.writeText(`![${name}](assets/${store.id}.graph.svg)`)
    }, 'Link copied. Paste it into a doc at the top of the folder. From a subfolder, start it with ../'),
    mermaid: attempt(() => navigator.clipboard.writeText('```mermaid\n' + toMermaid(history.present) + '```\n'), 'Mermaid copied. Paste it into a Galley doc.')
  }
  for (const [id, onClick] of Object.entries(buttons)) $(id).addEventListener('click', onClick)
  $('file').onchange = attempt(async () => {
    const [file] = $('file').files
    $('file').value = ''
    if (file) await addGraph(refit(parseGraph(await file.text())))
  })
  $('title').oninput = () => app.change({ ...history.present, title: $('title').value }, 'title')
  $('title').onchange = app.settle
  // Letting go of a slider, a colour or a text box ends that one undo step.
  $('inspector').addEventListener('change', event => { if (event.target.matches('input, textarea')) app.settle() })
  $('title').onkeydown = event => { if (event.key === 'Enter') canvas.focus() }

  const setTheme = theme => {
    document.documentElement.dataset.theme = theme
    $('theme').textContent = theme === 'dark' ? 'Light' : 'Dark'
    localStorage.setItem('galley-graph-theme', theme)
  }
  $('theme').onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark')
  setTheme(localStorage.getItem('galley-graph-theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'))

  document.addEventListener('click', event => {
    document.querySelectorAll('.menu[open]').forEach(menu => { if (!menu.contains(event.target) || event.target.closest('.items')) menu.open = false })
  })

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') document.querySelectorAll('.menu[open]').forEach(menu => { menu.open = false })
    const isCommand = event.metaKey || event.ctrlKey, key = event.key.toLowerCase()
    if (isCommand && key === 's') { event.preventDefault(); return void save().then(() => { if (store.isKept(history.present)) say('Saved. Every change saves by itself.') }) }
    if ($('library').open) return
    if (event.target.closest('input, textarea, select')) return
    const onKey = isCommand ? {
      z: () => event.shiftKey ? buttons.redo() : buttons.undo(), y: buttons.redo, d: act.duplicate,
      a: () => app.select(history.present.nodes.map(node => node.id)),
      '=': buttons['zoom-in'], '-': buttons['zoom-out'], 0: buttons['zoom-reset']
    }[key] : null
    if (onKey) { event.preventDefault(); return onKey() }
    if (isCommand || !selection.size || event.target.closest('button, summary')) return
    const arrow = { arrowup: [0, -1], arrowdown: [0, 1], arrowleft: [-1, 0], arrowright: [1, 0] }[key]
    if (key === 'escape') app.select([])
    else if (key === 'backspace' || key === 'delete') { event.preventDefault(); act.remove() }
    else if (key === 'enter' && selection.size === 1) { event.preventDefault(); app.write([...selection][0]) }
    else if (arrow) {
      event.preventDefault()
      const by = event.shiftKey ? 50 : 10
      app.change(patchNodes(history.present, selection, node => ({ x: node.x + arrow[0] * by, y: node.y + arrow[1] * by })), 'nudge')
    }
  })
  document.addEventListener('keyup', event => { if (event.key.startsWith('Arrow')) app.settle() })
  const isTyping = event => event.target.closest?.('input, textarea')
  document.addEventListener('copy', event => {
    const parts = copyParts(history.present, selection)
    if (isTyping(event) || !parts.nodes.length) return
    event.preventDefault()
    clipboard = parts
    event.clipboardData.setData('text/plain', parts.nodes.map(node => node.label).filter(Boolean).join('\n'))
  })
  document.addEventListener('paste', event => { if (!isTyping(event) && clipboard) { event.preventDefault(); paste(clipboard) } })

  const center = () => [(canvas.clientWidth / 2 - view.x) / view.k, (canvas.clientHeight / 2 - view.y) / view.k]
  let hasDropped = false
  drawPalette($('palette'), tools, tools.catalogue, {
    onAdd(part) {
      if (hasDropped) { hasDropped = false; return }
      let [x, y] = center()
      while (history.present.nodes.some(node => Math.abs(node.x + node.w / 2 - x) < 10 && Math.abs(node.y + node.h / 2 - y) < 10)) { x += 30; y += 30 }
      app.addAt(part, [x, y])
    },
    onDrag(event, part, svg) {
      if (event.button !== 0) return
      const button = event.currentTarget, from = [event.clientX, event.clientY]
      let ghost = null
      hasDropped = false
      button.setPointerCapture(event.pointerId)
      button.onpointermove = next => {
        if (!ghost && Math.hypot(next.clientX - from[0], next.clientY - from[1]) > 5) document.body.append(ghost = element('div', { className: 'ghost', innerHTML: svg }))
        if (ghost) Object.assign(ghost.style, { left: `${next.clientX}px`, top: `${next.clientY}px` })
      }
      button.onpointerup = button.onpointercancel = last => {
        button.onpointermove = button.onpointerup = button.onpointercancel = null
        if (!ghost) return
        ghost.remove()
        hasDropped = true
        setTimeout(() => { hasDropped = false })
        const box = canvas.getBoundingClientRect(), x = last.clientX - box.left, y = last.clientY - box.top
        if (last.type === 'pointerup' && x > 0 && y > 0 && x < box.width && y < box.height) app.addAt(part, [(x - view.x) / view.k, (y - view.y) / view.k])
      }
    }
  })
  listen(app, canvas)
  document.addEventListener('visibilitychange', () => { if (document.hidden && !store.isKept(history.present)) save() })
  window.addEventListener('pagehide', () => { app.finishWriting(); store.set(history.present); store.leave() })

  let recovered = null
  try {
    recovered = await store.recover()
  } catch (error) {
    say(`Unsaved changes are still in this browser, but they could not be saved. ${error.message}`, true)
  }
  const { graphs } = await store.list()
  $('doc-link').hidden = !store.isDocs
  const id = [recovered, location.hash.slice(1), graphs[0]?.id].find(wanted => graphs.some(graph => graph.id === wanted))
  if (id) await openGraph(id)
  else await show(TEMPLATES[0].build(measure))
  window.addEventListener('hashchange', () => { const next = location.hash.slice(1); if (next && next !== store.id) attempt(() => openGraph(next))() })
}

start().catch(error => {
  console.error(error)
  $('empty').textContent = `Galley Graph could not start. ${error.message}`
})
