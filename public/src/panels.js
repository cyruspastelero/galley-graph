import { defaultColor, drawNode, inkOn, wholeSvg } from './draw.js'
import { emptyGraph, FONTS, KINDS, makeNode, PENS } from './model.js'
import { fontOf, sizeOf } from './lettering.js'
import { TEMPLATES } from './templates.js'

const FILL_COLORS = ['#ffd34b', '#ff9270', '#f2c7ad', '#b8d9c9', '#a5b8ff', '#d6cce7', '#ffffff']
const INK_COLORS = ['#173651', '#241e29', '#383c3b', '#c4314b', '#1f7a4d', '#0061d1', '#f2f0ea']
const PAPERS = ['#ffffff', '#fbf7ec', '#eef4fb', '#f1f6f1', '#171717']

export function element(tag, props = {}, ...children) {
  const made = document.createElement(tag)
  for (const [name, value] of Object.entries(props)) {
    if (name in made && name !== 'list') made[name] = value
    else made.setAttribute(name, value)
  }
  made.append(...children)
  return made
}

const field = (name, control) => element('label', { className: 'field' }, element('span', { textContent: name }), control)
// A label may hold one control only. Rows of buttons use a named group.
const row = (name, control) => {
  control.setAttribute('role', 'group')
  control.setAttribute('aria-label', name)
  return element('div', { className: 'field' }, element('span', { textContent: name }), control)
}
const heading = text => element('h2', { textContent: text })

function segments(key, options, current, pick) {
  return element('div', { className: 'segments' }, ...options.map(([value, name]) =>
    element('button', { textContent: name, 'data-key': `${key}-${value}`, 'aria-pressed': String(value === current), onclick: () => pick(value) })))
}

function swatches(key, colors, current, pick) {
  const custom = element('input', { type: 'color', title: 'Any colour', 'aria-label': 'Any colour', 'data-key': `${key}-custom`, value: current ?? '#000000' })
  custom.oninput = () => pick(custom.value, key)
  return element('div', { className: 'swatches' }, ...colors.map(color => {
    const button = element('button', { title: color, 'aria-label': `Colour ${color}`, 'data-key': `${key}-${color}`, 'aria-pressed': String(color === current), onclick: () => pick(color, null) })
    button.style.background = color
    return button
  }), custom)
}

function range(key, value, [min, max, step], pick) {
  const slider = element('input', { type: 'range', 'data-key': key, min, max, step })
  slider.value = value
  slider.oninput = () => pick(Number(slider.value), key)
  return slider
}

function choice(key, options, current, pick) {
  const list = element('select', { 'data-key': key }, ...options.map(([value, name]) => element('option', { value, textContent: name })))
  list.value = current
  list.onchange = () => pick(list.value)
  return list
}

function numberBox(key, name, value, pick) {
  const box = element('input', { type: 'number', 'data-key': key, 'aria-label': name, title: name, min: 24, max: 4000, value: Math.round(value) })
  box.onchange = () => pick(Math.max(24, Math.min(4000, Math.round(Number(box.value)) || 24)))
  return box
}

const OPEN_GROUPS = 5
const CAPITALS = { api: 'API', cdn: 'CDN', dns: 'DNS', vm: 'VM', 'ci-cd': 'CI/CD' }
/** What an icon is called on the canvas: "Cloud Run" or "Load balancer". */
export function iconLabel(name, use) {
  if (name.startsWith('gcp-')) return use.split(':')[0]
  return CAPITALS[name] ?? name[0].toUpperCase() + name.slice(1).replaceAll('-', ' ')
}

// Drawn at the size it is shown, so the pen keeps its weight.
export function sample(kind, tools, pen = 'fine') {
  const { w, h, fill = 'none' } = KINDS[kind], k = Math.min(56 / w, 36 / h)
  const isText = kind === 'text'
  const node = makeNode(kind, { id: `n${kind}`, label: isText ? 'Text' : '', size: isText ? 20 : null, w: w * k, h: isText ? 30 : h * k, fill })
  return `<svg viewBox="-3 -3 ${node.w + 6} ${node.h + 6}" aria-hidden="true">${drawNode({ ...emptyGraph(), pen }, node, tools)}</svg>`
}

export function drawPalette(root, tools, catalogue, { onAdd, onDrag }) {
  const tile = (name, svg, part) => {
    const button = element('button', { className: 'tile', title: name, 'aria-label': `Add ${name}`, innerHTML: svg })
    button.onclick = () => onAdd(part)
    button.onpointerdown = event => onDrag(event, part, svg)
    return button
  }
  const icons = Object.entries(catalogue).map(([name, { group, use, also }]) => ({
    group,
    words: [name, use, ...also].join(' ').toLowerCase(),
    button: tile(`${name}: ${use}`, `<svg viewBox="0 0 64 64" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${tools.icons[name]}</svg>`, { kind: 'icon', icon: name, label: iconLabel(name, use) })
  }))
  const none = element('p', { className: 'hint', textContent: 'No icon matches. Try a plainer word.', hidden: true })
  const groups = [...new Set(icons.map(({ group }) => group))].map((title, i) => {
    const mine = icons.filter(({ group }) => group === title)
    const count = element('span', { textContent: mine.length })
    const box = element('details', { className: 'group-of', open: i < OPEN_GROUPS }, element('summary', {}, title, count),
      element('div', { className: 'tiles icons' }, ...mine.map(({ button }) => button)))
    return { box, mine, count, isOpen: i < OPEN_GROUPS }
  })
  const search = element('input', { type: 'search', placeholder: 'Search icons', 'aria-label': 'Search icons' })
  search.oninput = () => {
    const query = search.value.trim().toLowerCase()
    icons.forEach(({ words, button }) => { button.hidden = !words.includes(query) })
    for (const group of groups) {
      const found = group.mine.filter(({ button }) => !button.hidden).length
      group.box.hidden = !found
      group.box.open = query ? true : group.isOpen
      group.count.textContent = found
    }
    none.hidden = groups.some(({ box }) => !box.hidden)
  }
  root.replaceChildren(heading('Shapes'),
    element('p', { className: 'hint', textContent: 'Click to add, or drag onto the canvas.' }),
    element('div', { className: 'tiles' }, ...Object.entries(KINDS).filter(([kind]) => kind !== 'icon')
      .map(([kind, { name }]) => tile(name, sample(kind, tools), { kind }))),
    heading('Icons'), search, none, ...groups.map(({ box }) => box))
}

const previews = new Map()
function templateTile({ name, build }, tools, act) {
  if (!previews.has(name)) previews.set(name, wholeSvg(build(tools.measure), tools, { margin: 16 }))
  return element('button', { className: 'template', 'data-key': `start-${name}`, onclick: () => act.start(build) },
    element('span', { innerHTML: previews.get(name), 'aria-hidden': 'true' }), name)
}

function graphPanel(graph, tools, act) {
  const pens = PENS.map(pen => element('button', {
    className: 'tile', title: pen, 'aria-label': `${pen} pen`, 'data-key': `pen-${pen}`, 'aria-pressed': String(graph.pen === pen),
    innerHTML: sample('box', tools, pen), onclick: () => act.graph({ pen })
  }))
  const fonts = FONTS.map(font => {
    const button = element('button', { className: 'tile word', textContent: 'Hello', title: font, 'aria-label': font, 'data-key': `font-${font}`, 'aria-pressed': String(fontOf(graph) === font), onclick: () => act.graph({ font }) })
    button.style.fontFamily = `"${font}"`
    return button
  })
  return [
    heading('Pen'), element('div', { className: 'tiles' }, ...pens),
    heading('Lettering'), element('div', { className: 'tiles icons' }, ...fonts),
    heading('Paper'), swatches('paper', PAPERS, graph.paper, (paper, merge) => act.graph({ paper }, merge)),
    heading('New graph from'), ...TEMPLATES.map(template => templateTile(template, tools, act)),
    heading('Shortcuts'), element('p', { className: 'hint', textContent: 'Click a blue + for a connected step. Drag it to join two shapes. Hold Space to move around, and Shift to select more. ⌘C, ⌘V and ⌘D copy, paste and duplicate.' })
  ]
}

function iconChoice({ catalogue }, current, pick) {
  const list = choice('icon', [['', 'None']], '', name => pick(name || null))
  for (const title of new Set(Object.values(catalogue).map(({ group }) => group))) {
    list.append(element('optgroup', { label: title }, ...Object.entries(catalogue).filter(([, { group }]) => group === title)
      .map(([name, { use }]) => element('option', { value: name, textContent: iconLabel(name, use) }))))
  }
  list.value = current ?? ''
  return list
}

function nodePanel(graph, nodes, tools, act) {
  const [first] = nodes
  const isGroup = nodes.every(node => node.kind === 'frame')
  const set = (patch, merge = null) => act.nodes(patch, merge)
  const kinds = Object.entries(KINDS).filter(([kind]) => kind !== 'icon' && kind !== 'frame').map(([kind, { name }]) => element('button', {
    className: 'tile', title: name, 'aria-label': name, 'data-key': `kind-${kind}`, 'aria-pressed': String(first.kind === kind), innerHTML: sample(kind, tools), onclick: () => set({ kind })
  }))
  const iconPick = iconChoice(tools, first.icon, icon => set({ icon }))
  return [
    ...(nodes.length === 1 ? [heading(isGroup ? 'Group name' : 'Text'), labelBox('node-label', first.label, label => set({ label }, 'label'))] : [heading(`${nodes.length} shapes`)]),
    ...(isGroup ? [] : [heading('Shape'), element('div', { className: 'tiles icons' }, ...kinds)]),
    heading('Style'),
    row('Fill', segments('fill', [['none', 'None'], ['pen', 'Marker'], ['solid', 'Solid']], first.fill, fill => set({ fill }))),
    row('Colour', swatches('color', FILL_COLORS, first.color ?? defaultColor(graph), (color, merge) => set(node => ({ color, fill: node.fill === 'none' ? 'solid' : node.fill }), merge))),
    row('Ink', swatches('ink', INK_COLORS, first.ink ?? inkOn(graph), (ink, merge) => set({ ink }, merge))),
    ...(isGroup ? [] : [
      field('Text size', range('size', sizeOf(graph, first), [10, 48, .5], (size, merge) => set({ size }, merge))),
      field('Icon', iconPick),
      ...(first.icon && first.kind !== 'icon' ? [field('Icon size', range('icon-size', first.iconSize, [16, 160, 2], (iconSize, merge) => set({ iconSize }, merge)))] : [])]),
    row('Size', element('div', { className: 'pair' }, numberBox('w', 'Width', first.w, w => set({ w })), numberBox('h', 'Height', first.h, h => set({ h })))),
    element('button', { className: 'wide', textContent: 'Reset style', 'data-key': 'reset', onclick: () => set(node => ({ fill: KINDS[node.kind].fill ?? 'none', color: null, ink: null, size: null, iconSize: 36 })) }),
    element('button', { className: 'wide', textContent: 'Duplicate', 'data-key': 'duplicate', onclick: act.duplicate }),
    element('button', { className: 'wide danger', textContent: 'Delete', onclick: act.remove })
  ]
}

function labelBox(key, value, pick) {
  const box = element('textarea', { 'data-key': key, value, 'aria-label': 'Text', maxLength: 1000 })
  box.oninput = () => pick(box.value)
  return box
}

function edgePanel(graph, edges, act) {
  const [first] = edges
  const set = (patch, merge = null) => act.edges(patch, merge)
  const heads = [['none', 'None'], ['arrow', 'Arrow'], ['open', 'Open arrow'], ['dot', 'Dot']]
  const sides = [['auto', 'Automatic'], ['top', 'Top'], ['right', 'Right'], ['bottom', 'Bottom'], ['left', 'Left']]
  return [
    ...(edges.length === 1 ? [heading('Arrow label'), labelBox('edge-label', first.label, label => set({ label }, 'label'))] : [heading(`${edges.length} arrows`)]),
    heading('Style'),
    row('Path', segments('route', [['elbow', 'Elbow'], ['curved', 'Curved'], ['straight', 'Straight']], first.route, route => set({ route }))),
    ...(first.route === 'elbow' ? [field('Bend', range('bend', first.bend, [.1, .9, .02], (bend, merge) => set({ bend }, merge)))] : []),
    row('Line', segments('dashed', [[false, 'Solid'], [true, 'Dashed']], first.dashed, dashed => set({ dashed }))),
    field('Start', choice('start', heads, first.start, start => set({ start }))),
    field('End', choice('end', heads, first.end, end => set({ end }))),
    row('Ink', swatches('edge-ink', INK_COLORS, first.ink ?? inkOn(graph), (ink, merge) => set({ ink }, merge))),
    field('Text size', range('edge-size', sizeOf(graph, first), [10, 48, .5], (size, merge) => set({ size }, merge))),
    field('Leaves from', choice('from-side', sides, first.fromSide, fromSide => set({ fromSide }))),
    field('Arrives at', choice('to-side', sides, first.toSide, toSide => set({ toSide }))),
    element('button', { className: 'wide', textContent: 'Reverse', 'data-key': 'reverse', onclick: () => set(edge => ({ from: edge.to, to: edge.from, fromSide: edge.toSide, toSide: edge.fromSide })) }),
    element('button', { className: 'wide danger', textContent: 'Delete', onclick: act.remove })
  ]
}

export function drawInspector(root, graph, selection, tools, act) {
  const active = root.contains(document.activeElement) ? document.activeElement : null
  const nodes = graph.nodes.filter(node => selection.has(node.id)), edges = graph.edges.filter(edge => selection.has(edge.id))
  // Rebuilding under a slider or a text box would take it out of the person's hand.
  const subject = nodes.length ? nodes.map(node => node.id).join() : edges.map(edge => edge.id).join()
  const isBusy = active?.matches('textarea, input[type="range"], input[type="color"]')
  if (isBusy && root.dataset.subject === subject && !act.isSettled()) return
  const { key } = active?.dataset ?? {}, scroll = root.scrollTop
  const caret = active?.tagName === 'TEXTAREA' ? [active.selectionStart, active.selectionEnd] : null
  root.dataset.subject = subject
  root.replaceChildren(...(nodes.length ? nodePanel(graph, nodes, tools, act) : edges.length ? edgePanel(graph, edges, act) : graphPanel(graph, tools, act)))
  root.scrollTop = scroll
  const again = key && root.querySelector(`[data-key="${CSS.escape(key)}"]`)
  if (again) {
    again.focus({ preventScroll: true })
    if (caret) again.setSelectionRange(...caret)
  }
}
