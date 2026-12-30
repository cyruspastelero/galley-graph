import { centerOf, inside, membersOf, nodeById } from './geometry.js'
import { fontOf, sizeOf } from './lettering.js'
import { inkOn } from './draw.js'
import { CORNERS, PORTS } from './view.js'

const GRID = 10
export const snap = value => Math.round(value / GRID) * GRID
const boxFrom = (a, b) => ({ x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) })

/** Turns the mouse, touch and wheel into changes. `app` holds the state and does the work. */
export function listen(app, canvas) {
  let isSpace = false
  const point = event => {
    const box = canvas.getBoundingClientRect(), { view } = app.state
    return [(event.clientX - box.left - view.x) / view.k, (event.clientY - box.top - view.y) / view.k]
  }
  const nodeAt = (p, except) => app.state.graph.nodes.findLast(node => node.kind !== 'frame' && node.id !== except && inside(node, p))
    ?? app.state.graph.nodes.findLast(node => node.kind === 'frame' && node.id !== except && inside(node, p))

  // One drag from press to release. `move` gets the point, `end` gets whether the pointer really moved.
  function drag(event, move, end) {
    const start = [event.clientX, event.clientY]
    let hasMoved = false
    canvas.setPointerCapture(event.pointerId)
    const onMove = next => {
      if (next.pointerId !== event.pointerId) return
      hasMoved ||= Math.hypot(next.clientX - start[0], next.clientY - start[1]) > 4
      if (hasMoved) move(point(next), next)
    }
    const stop = last => {
      if (last.pointerId !== event.pointerId) return
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', stop)
      canvas.removeEventListener('pointercancel', stop)
      app.setMode({ kind: 'idle' })
      end?.(hasMoved && last.type === 'pointerup', point(last))
      app.settle()
    }
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerup', stop)
    canvas.addEventListener('pointercancel', stop)
  }

  function pan(event) {
    const { view } = app.state, start = [event.clientX, event.clientY]
    drag(event, (_, next) => app.setView({ ...view, x: view.x + next.clientX - start[0], y: view.y + next.clientY - start[1] }))
  }

  function moveParts(event, first) {
    const { graph, selection } = app.state
    const ids = new Set(selection)
    graph.nodes.filter(node => ids.has(node.id) && node.kind === 'frame').forEach(frame => membersOf(graph, frame).forEach(id => ids.add(id)))
    const from = point(event), lead = nodeById(graph, first)
    drag(event, to => {
      app.setMode({ kind: 'move' })
      const dx = snap(lead.x + to[0] - from[0]) - lead.x, dy = snap(lead.y + to[1] - from[1]) - lead.y
      app.change({ ...graph, nodes: graph.nodes.map(node => ids.has(node.id) ? { ...node, x: node.x + dx, y: node.y + dy } : node) }, 'move')
    })
  }

  function resize(event, corner) {
    const { graph, selection } = app.state
    const node = graph.nodes.find(item => selection.has(item.id)), [right, bottom] = CORNERS[corner]
    drag(event, ([x, y]) => {
      const w = Math.min(4000, Math.max(30, right ? snap(x) - node.x : node.x + node.w - snap(x)))
      const h = Math.min(4000, Math.max(30, bottom ? snap(y) - node.y : node.y + node.h - snap(y)))
      const next = { ...node, w, h, x: right ? node.x : node.x + node.w - w, y: bottom ? node.y : node.y + node.h - h }
      app.change({ ...graph, nodes: graph.nodes.map(item => item.id === node.id ? next : item) }, 'resize')
    })
  }

  function connect(event, side) {
    const { graph, selection } = app.state
    const node = graph.nodes.find(item => selection.has(item.id)), [x, y] = PORTS[side]
    const from = [node.x + node.w * x, node.y + node.h * y]
    drag(event, to => app.setMode({ kind: 'connect', from, to, target: nodeAt(to, node.id) }), (hasMoved, to) => {
      const target = hasMoved && nodeAt(to, node.id)
      if (target) app.join(node.id, target.id)
      else if (hasMoved && inside(node, to)) app.join(node.id, node.id)
      else if (hasMoved) app.grow(node.id, side, to)
      else app.grow(node.id, side)
    })
  }

  function marquee(event) {
    const from = point(event), before = event.shiftKey ? app.state.selection : new Set()
    if (!event.shiftKey) app.select([])
    drag(event, to => {
      const box = boxFrom(from, to)
      const caught = app.state.graph.nodes.filter(node => node.x >= box.x && node.y >= box.y && node.x + node.w <= box.x + box.w && node.y + node.h <= box.y + box.h)
      app.setMode({ kind: 'marquee', box })
      app.select([...before, ...caught.map(node => node.id)])
    })
  }

  canvas.addEventListener('pointerdown', event => {
    app.finishWriting()
    if (event.button === 1 || (event.button === 0 && isSpace)) { event.preventDefault(); return pan(event) }
    if (event.button !== 0) return
    const { corner } = event.target.dataset, side = event.target.closest('.port')?.dataset.side
    if (corner) return resize(event, corner)
    if (side) return connect(event, side)
    const id = event.target.closest('[data-id]')?.dataset.id
    if (!id) return marquee(event)
    const { selection } = app.state
    if (event.shiftKey) return app.select(selection.has(id) ? [...selection].filter(other => other !== id) : [...selection, id])
    if (!selection.has(id)) app.select([id])
    if (nodeById(app.state.graph, id)) moveParts(event, id)
  })

  canvas.addEventListener('dblclick', event => {
    if (event.target.closest('.port, .grip')) return
    // Pointer capture sends the event to the canvas, so look the part up by where it is.
    const under = document.elementsFromPoint(event.clientX, event.clientY).map(item => item.closest?.('[data-id]')).find(Boolean)
    if (under) return app.write(under.dataset.id)
    const [x, y] = point(event)
    app.addAt({ kind: 'box' }, [x, y], true)
  })

  canvas.addEventListener('focusin', event => {
    const id = event.target.dataset?.id
    if (id && event.target.matches(':focus-visible') && !app.state.selection.has(id)) app.select([id])
  })

  canvas.addEventListener('wheel', event => {
    event.preventDefault()
    app.finishWriting()
    const { view } = app.state
    if (!event.ctrlKey && !event.metaKey) return app.setView({ ...view, x: view.x - event.deltaX, y: view.y - event.deltaY })
    const box = canvas.getBoundingClientRect()
    app.zoom(Math.exp(-Math.max(-60, Math.min(60, event.deltaY)) * .01), [event.clientX - box.left, event.clientY - box.top])
  }, { passive: false })

  const setSpace = isDown => { isSpace = isDown; canvas.classList.toggle('pan', isDown) }
  window.addEventListener('blur', () => setSpace(false))
  window.addEventListener('keyup', event => { if (event.code === 'Space') setSpace(false) })
  window.addEventListener('keydown', event => {
    if (event.code === 'Space' && !event.target.closest('input, textarea, select, button, summary')) { event.preventDefault(); setSpace(true) }
  })
}

/** Opens a text box over a shape or an arrow. Returns a function that keeps the text and closes it. */
export function openWriter({ graph, view }, part, middle, onDone) {
  const isNode = 'kind' in part, size = sizeOf(graph, part) * view.k * (isNode ? 1 : .88)
  const [cx, cy] = isNode ? centerOf(part) : middle
  const width = Math.max(120, (isNode ? part.w : 140) * view.k)
  const box = document.createElement('textarea')
  Object.assign(box, { className: 'write', value: part.label, maxLength: 1000 })
  box.setAttribute('aria-label', isNode ? 'Shape text' : 'Arrow label')
  Object.assign(box.style, { background: graph.paper, color: inkOn(graph), left: `${view.x + cx * view.k - width / 2}px`, width: `${width}px`, font: `${size}px "${fontOf(graph)}"` })
  document.getElementById('stage').append(box)
  const fit = () => {
    box.style.height = '0'
    box.style.height = `${box.scrollHeight}px`
    box.style.top = part.kind === 'frame' ? `${view.y + part.y * view.k}px` : `${view.y + cy * view.k - box.offsetHeight / 2}px`
  }
  let isOpen = true
  const close = isKept => {
    if (!isOpen) return
    isOpen = false
    const { value } = box
    box.remove()
    onDone(isKept ? value.trim() : part.label)
  }
  box.oninput = fit
  box.onblur = () => close(true)
  box.onkeydown = event => {
    event.stopPropagation()
    if (event.isComposing) return
    if (event.key === 'Escape') close(false)
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); close(true) }
  }
  fit()
  box.focus()
  box.select()
  return () => close(true)
}
