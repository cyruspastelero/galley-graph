// Coordinates and pen widths are in SVG user units. Shape origins are top left.
// Create one pen per diagram and draw in order to replay the same strokes.
// Tones 0..3 select paper, result, service and decision colours.
const pens = {
  fine: {
    font: 'Patrick Hand', size: 19, baseline: .32, ink: '#173651',
    weight: 1.19, flex: .78, bow: 1.15, tilt: 1.15, accent: '#ffd34b',
    colors: ['#fff', '#fff', '#fff', '#fff']
  },
  brush: {
    font: 'Shantell Sans', size: 15.5, baseline: .33, ink: '#241e29',
    weight: 2.55, flex: 2.7, bow: 2.1, tilt: 2.5, accent: '#ff845e',
    colors: ['#fff', '#ff9270', '#a5b8ff', '#ffdc70']
  },
  pencil: {
    font: 'Kalam', size: 17.5, baseline: .36, ink: '#383c3b',
    weight: 1.45, flex: .75, bow: 1.45, tilt: 1.65, accent: '#a1cbbb',
    colors: ['#fff', '#b8d9c9', '#d6cce7', '#f2c7ad']
  }
}

function number(value) {
  if (!Number.isFinite(value)) throw new RangeError('Expected a finite SVG coordinate')
  return Number(value.toFixed(2))
}
const coords = values => values.map(number).join(' ')
const add = ([x, y], [dx, dy]) => [x + dx, y + dy]
const scale = ([x, y], factor) => [x * factor, y * factor]
const sub = (a, b) => add(a, scale(b, -1))
const length = vector => Math.hypot(...vector)
const unit = vector => scale(vector, 1 / (length(vector) || 1))
const normal = ([x, y]) => [-y, x]
const mix = (a, b, t) => add(a, scale(sub(b, a), t))
const escapeHtml = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const group = (x, y, content) => `<g transform="translate(${coords([x, y])})">${content}</g>`
const data = ([start, ...curves]) => 'M' + coords(start) + curves.map(c => 'C' + coords(c)).join('')
const paint = (d, color, opacity = 1) => `<path fill="${color}" opacity="${opacity}" d="${d}"/>`

function sweep(a, b, amount = 0) {
  const lift = scale(normal(unit(sub(b, a))), amount)
  return [a, [...add(mix(a, b, .29), lift), ...add(mix(a, b, .72), lift), ...b]]
}

// A second contour puts pressure on the downstroke and lifts off toward the tip.
function pressure(a, curve, width) {
  const b = curve.slice(0, 2), c = curve.slice(2, 4), d = curve.slice(4)
  const start = scale(normal(unit(sub(b, a))), width)
  const end = scale(normal(unit(sub(d, c))), width * .41)
  return 'M' + coords(a) + 'C' + coords([...add(b, start), ...add(c, end), ...d]) +
    'C' + coords([...sub(c, end), ...sub(b, start), ...a]) + 'Z'
}

export function createKit(style, seed = 1) {
  if (!Object.hasOwn(pens, style) || !Number.isInteger(seed)) throw new TypeError('Expected a pen name and integer seed')
  const pen = pens[style]
  const fine = style === 'fine', brush = style === 'brush', pencil = style === 'pencil'
  const { ink, accent } = pen
  let state = seed >>> 0
  function random(low, high) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return low + (high - low) * state / 4294967296
  }
  const drift = amount => random(-amount, amount)
  const tilt = () => drift(pen.tilt)
  const stroke = (d, width, opacity, dash = '') =>
    `<path d="${d}" fill="none" stroke="${ink}" stroke-width="${number(width)}" stroke-linecap="round" stroke-linejoin="round" opacity="${opacity}"${dash}/>`

  function trace(path, weight = 1, dashed = false) {
    const d = data(path)
    const width = pen.weight * weight
    const dash = dashed ? ` stroke-dasharray="${brush ? '9 7 6 7' : '6 5 7 5'}"` : ''
    let marks = stroke(d, width, pencil ? .69 : 1, dash)
    if (dashed) return marks
    let start = path[0]
    for (const curve of path.slice(1)) {
      const end = curve.slice(4)
      const distance = length(sub(end, start))
      const down = brush ? 1 + .32 * (end[1] - start[1]) / (distance || 1) : 1
      const force = (pen.weight * .62 + pen.flex * random(.52, 1.12) * down) * weight
      marks += paint(pressure(start, curve, force), ink, pencil ? .38 : 1)
      if (pencil && distance > 7) {
        const offset = scale(normal(unit(sub(end, start))), random(1.1, 2.1))
        const echo = [add(start, scale(offset, .35)), [...add(curve.slice(0, 2), offset),
          ...add(curve.slice(2, 4), scale(offset, 1.6)), ...add(end, scale(offset, drift(.85)))]]
        marks += stroke(data(echo), .66, .49, ' stroke-dasharray="13 1 2 1 6 2"')
      }
      start = end
    }
    return marks
  }

  function move(a, b) {
    const distance = length(sub(b, a))
    const path = sweep(a, b, drift(pen.bow) * Math.min(1, distance / 55))
    if (brush && distance > 18) {
      // The nib slows as it touches down, then runs out quickly.
      const touch = mix(a, path[1].slice(0, 2), .36)
      path[1].splice(0, 2, ...touch)
    }
    return path
  }
  function swipe(x, y, w, h) {
    const lift = Math.min(h * .19, 2.8) * random(.45, 1.3)
    return paint(`M${coords([x, y])} q${coords([w * .59, -lift, w, -lift])} l${coords([-h * .19, h])} q${coords([-w * .6, -lift * .3, -w, lift])}Z`, accent, .88)
  }

  // The fill has its own registration. A pencil wash pools along one edge.
  function color(paths, w, h, tone, solid = false) {
    if (!Number.isInteger(tone) || !pen.colors[tone]) throw new RangeError('Expected tone 0 through 3')
    const outline = parts => parts.map((path, i) => (i ? 'L' : 'M') + data(path).slice(1)).join('') + 'Z'
    const d = outline(paths)
    if (!tone) return paint(d, '#fff')
    if (fine) {
      const height = Math.min(h * .29, 17)
      return solid ? paint(d, accent, .73) : paint(d, '#fff') +
        swipe(w * .17, (h - height) / 2 + 2 + (tone === 2 ? Math.min(h * .12, 7) : 0), w * .66, height)
    }
    const fill = pen.colors[tone]
    const shift = Math.min(1, h / 30, w / 30)
    if (brush) return group(random(-5, -2) * shift, random(2, 5) * shift, paint(d, fill))
    const bloom = paths.map(path => path.map(segment => segment.map((v, i) =>
      v + shift * drift(i < 4 && segment.length === 6 ? 6 : 2))))
    const wash = outline(bloom)
    return group(1.7 * shift, -1.3 * shift, paint(d, fill, .29)) +
      group(-2 * shift, 2 * shift, paint(wash, fill, .53)) +
      `<path d="${wash}" fill="none" stroke="${fill}" stroke-width="4" opacity=".3" stroke-linejoin="round"/>`
  }

  function shape(x, y, w, h, paths, tone, details = '', solid = false) {
    return group(x, y, color(paths, w, h, tone, solid) + paths.map(path => trace(path)).join('') + details)
  }

  // Four separate pulls. Where two meet, the ruler may have slipped a little.
  function corners(w, h) {
    const t = Math.min(1, w / 35, h / 32)
    const lean = () => tilt() * t
    return [[lean(), lean()], [w + lean(), lean()], [w + lean(), h + lean()], [lean(), h + lean()]]
  }

  function edges(points, reach = 1) {
    return points.map((a, i) => {
      const b = points[(i + 1) % points.length]
      const direction = unit(sub(b, a))
      const over = () => random(-1, fine ? 3.7 : 2.3) * reach
      return move(sub(a, scale(direction, over())), add(b, scale(direction, over())))
    })
  }
  function box(x, y, w, h, tone = 0) {
    return shape(x, y, w, h, edges(corners(w, h)), tone)
  }
  function diamond(x, y, w, h, tone = 3) {
    const dx = drift(w * .025), dy = drift(h * .04)
    const points = [[w / 2 + dx, 0], [w, h / 2 + dy], [w / 2 - dx, h], [0, h / 2 - dy]]
    return shape(x, y, w, h, edges(points, .63), tone)
  }

  function round(x, y, w, h, tone, radius) {
    const [a, b, c, d] = corners(w, h)
    const r = Math.min(radius, h * .5, w * .5)
    // Both turns of a semicircle share a tangent at the widest point.
    if (r === h / 2) {
      d[0] = a[0]
      d[1] = a[1] + h
      c[0] = b[0]
      c[1] = b[1] + h
    }
    if (r === w / 2) {
      b[0] = a[0] + w
      b[1] = a[1]
      c[0] = d[0] + w
      c[1] = d[1]
    }
    const k = r * random(.49, .63)
    const across = (start, end, dir) => {
      const p = add(start, [dir * r, 0]), q = add(end, [-dir * r, 0])
      const middle = move(p, q)
      return [add(start, [0, r * dir]),
        [...add(start, [0, (r - k) * dir]), ...add(start, [(r - k) * dir, 0]), ...p],
        middle[1], [...add(q, [k * dir, 0]), ...add(end, [0, dir * (r - k)]), ...add(end, [0, r * dir])]]
    }
    const top = across(a, b, 1), bottom = across(c, d, -1)
    if (r === h / 2) return shape(x, y, w, h, [top, bottom], tone)
    const join = (p, q) => move(p.at(-1).slice(4), q[0])
    return shape(x, y, w, h, [top, join(top, bottom), bottom, join(bottom, top)], tone)
  }

  function oval(cx, cy, rx, ry) {
    const slant = drift(.085) * ry
    const k = random(.51, .6)
    return [[cx - rx, cy + slant],
      [cx - rx, cy - ry * k, cx - rx * k, cy - ry, cx, cy - ry],
      [cx + rx * .6, cy - ry, cx + rx, cy - ry * .49, cx + rx, cy - slant],
      [cx + rx, cy + ry * k, cx + rx * .51, cy + ry, cx, cy + ry],
      [cx - rx * .6, cy + ry, cx - rx, cy + ry * .47, cx - rx, cy + slant - Math.min(1.4, ry * .1)]]
  }
  function circle(x, y, w, h = w, tone = 0) {
    return shape(x, y, w, h, [oval(w / 2, h / 2, w / 2, h / 2)], tone)
  }
  function database(x, y, w, h, tone = 2) {
    const r = Math.min(h * .16, w * .23, 12)
    const rim = oval(w / 2, r, w / 2, r)
    const base = oval(w / 2, h - r, w / 2, r)
    const right = move([w, r], [w, h - r]), left = move([0, h - r], [0, r])
    return shape(x, y, w, h, [rim.slice(0, 3), right, [[w, h - r], ...base.slice(3)], left],
      tone, trace([[w, r], ...rim.slice(3)], .84))
  }
  function document(x, y, w, h, tone = 0) {
    const wave = Math.min(h * .13, 10)
    const [a, b, c, d] = corners(w, h - wave)
    const foot = [c, [w * .68, h - wave * 4, w * .39, h + wave * 1.7, ...d]]
    return shape(x, y, w, h, [move(a, b), move(b, c), foot, move(d, a)], tone)
  }
  function cloud(x, y, w, h, tone = 2) {
    const crest = random(.38, .51)
    const path = [[w * .19, h * .95],
      [-.04, .97, -.06, .39, .13, .37], [.13, .16, .23, .1, .3, .19],
      [crest - .09, -.09, .64, -.06, .69, .24], [.82, .08, .91, .27, .89, .41],
      [1.05, .43, 1.04, .98, .83, .94], [.68, 1.02, .46, .94, .37, .97],
      [.28, .99, .22, .99, .17, .94]]
    return shape(x, y, w, h, [[path[0], ...path.slice(1).map(c => c.map((v, i) => v * (i % 2 ? h : w)))]], tone)
  }
  function sticky(x, y, w, h, tone = 3) {
    const [a, b, , d] = corners(w, h)
    const r = Math.min(19, w * .26, h * .26)
    const right = [w, h - r], foot = [w - r, h]
    const fold = trace([right, [w - r * .42, h - r, w - r * 1.15, h - 1.1 * r, ...foot]], .82)
    return shape(x, y, w, h, edges([a, b, right, foot, d], .38), tone, fold, true)
  }

  function text(x, y, value, size = pen.size, anchor = 'middle') {
    if (!['start', 'middle', 'end'].includes(anchor) || !Number.isFinite(size) || size <= 0) {
      throw new RangeError('Invalid text size or alignment')
    }
    return `<text x="${number(x)}" y="${number(y + size * pen.baseline)}" font-family="${pen.font}, sans-serif" font-size="${size}" text-anchor="${anchor}" fill="${ink}">${escapeHtml(value)}</text>`
  }
  function label(x, y, value, size = 16) {
    return `<g style="paint-order:stroke;stroke:white;stroke-width:6;stroke-linejoin:round">${text(x, y, value, size)}</g>`
  }
  function frame(x, y, w, h, title) {
    const sides = edges(corners(w, h), .7)
    const border = sides.map(side => trace(side, .58)).join('')
    return group(x, y, border + swipe(13, 22, Math.min(w - 24, 43), 5) + text(14, 17, title, 16, 'start'))
  }

  function headAt(tip, tangent, head) {
    const dir = unit(tangent)
    const size = brush ? 12 : 10
    const pos = (u, v) => add(tip, add(scale(dir, -size * u), scale(normal(dir), size * v)))
    if (head === 'dot') return paint(data(oval(...tip, size * .38, size * .39)), ink)
    const a = pos(1.04, -.44), b = pos(.9, .48)
    if (head === 'open') return trace(move(a, tip), .85) + trace(move(tip, b), .85)
    if (head !== 'arrow') throw new TypeError('Unknown arrowhead')
    const d = data([a, [...pos(.62, -.23), ...pos(.2, -.18), ...tip],
      [...pos(.32, .11), ...pos(.55, .34), ...b]]) + 'L' + coords(pos(.75, .01)) + 'Z'
    return paint(d, ink) + stroke(d, brush ? 1.35 : .9, pencil ? .7 : 1)
  }

  function routePath(points, route) {
    const path = [points[0]]
    let last = points[0]
    const pull = end => {
      path.push(move(last, end)[1])
      last = end
    }
    for (let i = 1; i < points.length; i++) {
      const p = points[i], previous = points[i - 1], next = points[i + 1]
      if (route === 'curved') {
        const before = points[i - 2] ?? previous
        const entry = scale(unit(sub(p, before)), length(sub(p, previous)) * .34)
        const exit = scale(unit(sub(next ?? p, previous)), length(sub(p, previous)) * .34)
        path.push([...add(previous, entry), ...sub(p, exit), ...p])
      } else if (route === 'elbow' && next) {
        const incoming = sub(previous, p), outgoing = sub(next, p)
        const r = Math.min(fine ? 6 : 12, length(incoming) * .42, length(outgoing) * .42)
        pull(add(p, scale(unit(incoming), r)))
        last = add(p, scale(unit(outgoing), r))
        path.push([...p, ...p, ...last])
      } else pull(p)
    }
    return path
  }

  function line(points, { route = 'straight', head, dashed = false } = {}) {
    if (!['straight', 'elbow', 'curved'].includes(route)) throw new TypeError('Unknown route')
    if (points.some(p => !Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite))) {
      throw new RangeError('Expected points with finite x and y coordinates')
    }
    const stops = points.filter((p, i) => !i || length(sub(p, points[i - 1])) > .01)
    if (stops.length < 2) return ''
    const path = routePath(stops, route)
    const tip = stops.at(-1), tangent = sub(tip, path.at(-1).slice(2, 4))
    if (head === 'arrow') {
      const inset = Math.min(5, length(tangent) * .76)
      path.at(-1).splice(4, 2, ...sub(tip, scale(unit(tangent), inset)))
    }
    return trace(path, .83, dashed) + (head ? headAt(tip, tangent, head) : '')
  }

  // Icon coordinates are pen landmarks on a 32-unit square. Only landmarks resize.
  function icon(name, x, y, size = 32) {
    const k = size / 32
    const point = (a, b) => [a * k, b * k]
    const mark = (a, b, c, d) => trace(move(point(a, b), point(c, d)), .78)
    const curve = (a, b, ...segments) => trace([point(a, b), ...segments.map(c => c.map(v => v * k))], .78)
    const ring = (a, b, r) => trace(oval(...point(a, b), r * k, r * k), .8)
    const dot = (a, b, r = 1.3) => paint(data(oval(...point(a, b), r * k, r * k)), ink)
    const patch = (a, b, r) => paint(data(oval(...point(a, b), r * k, r * k)), accent, .9)
    const rect = (a, b, w, h, weight = .73) => group(...point(a, b),
      edges(corners(w * k, h * k), .28).map(side => trace(side, weight)).join(''))
    const rack = top => rect(2, top, 28, 10, .59) + dot(8, top + 5, 1.6) + mark(19, top + 5, 25, top + 5)
    const icons = {
      person: () => patch(14, 10, 6) + ring(16, 8, 6) +
        curve(4, 29, [4, 14, 27, 12, 28, 28]) + mark(5, 29, 27, 28),
      browser: () => rect(2, 4, 28, 23) + mark(2, 11, 30, 11) + dot(6, 7.5, 1) + dot(10, 7.5, 1) +
        swipe(...point(8, 16), 17 * k, 4 * k) + mark(8, 21, 17, 21),
      server: () => swipe(...point(5, 22), 7 * k, 6 * k) + rack(3) + rack(19),
      phone: () => rect(7, 1, 18, 30) + mark(13, 5, 19, 5) + dot(16, 27) +
        swipe(...point(10, 12), 12 * k, 7 * k),
      lock: () => curve(9, 14, [7, -2, 25, -2, 23, 14]) + rect(5, 14, 22, 15) +
        patch(15, 22, 4.5) + dot(16, 20, 2) + mark(16, 21, 16, 25),
      message: () => curve(9, 22, [-1, 21, -1, 4, 15, 4], [36, 3, 34, 24, 16, 23]) +
        mark(9, 22, 7, 29) + mark(7, 29, 16, 23) + swipe(...point(8, 12), 17 * k, 4 * k) +
        dot(10, 14) + dot(16, 14) + dot(22, 14),
      clock: () => ring(16, 16, 13.5) + patch(16, 16, 4) + mark(16, 7, 16, 16) + mark(16, 16, 23, 19),
      spark: () => patch(12, 19, 8) + curve(13, 4, [15, 13, 16, 15, 25, 17],
        [16, 19, 15, 20, 13, 31], [11, 21, 10, 19, 1, 17], [10, 15, 11, 13, 13, 4]) +
        mark(25, 1, 25, 10) + mark(21, 6, 30, 5)
    }
    if (!Object.hasOwn(icons, name)) throw new TypeError('Unknown icon')
    return group(x, y, icons[name]())
  }

  // Screen interiors are left open for the caller's wireframe.
  function phoneScreen(x, y, w, h) {
    const radius = Math.min(w * .15, h * .1)
    return group(x, y, round(0, 0, w, h, 0, radius) +
      trace(move([w * .41, h * .068], [w * .59, h * .068]), 1.2) +
      trace(move([w * .34, h * .94], [w * .66, h * .94]), 1.25))
  }

  function browserScreen(x, y, w, h) {
    const bar = Math.min(h * .2, w * .16, 26)
    const dots = [.5, 1, 1.5].map(offset =>
      paint(data(oval(offset * bar, bar / 2, bar * .09, bar * .095)), ink))
    return group(x, y, round(0, 0, w, h, 0, bar * .35) +
      trace(move([0, bar], [w, bar]), .76) + dots.join('') +
      trace(move([bar * 2.2, bar / 2], [w - bar * .6, bar / 2]), .62))
  }

  // Draw shared borders only once. Frames stay transparent over lifelines.
  function border(w, h) {
    return edges(corners(w, h), .55).map(side => trace(side, .61)).join('')
  }

  function swimlane(x, y, w, h, roles, labelWidth = w * .16) {
    const row = h / roles.length
    let grid = border(w, h) + trace(move([labelWidth, 0], [labelWidth, h]), .61)
    roles.forEach((role, i) => {
      if (i) grid += trace(move([0, row * i], [w, row * i]), .58)
      grid += text(labelWidth / 2, row * (i + .5), role)
    })
    return group(x, y, grid)
  }

  function lifeline(x, y, h) {
    return trace(move([x, y], [x, y + h]), .66, true)
  }

  function activationBar(x, y, w, h) {
    return shape(x, y, w, h, edges(corners(w, h), .22), 0)
  }

  function sectionFrame(x, y, w, h, title, tabWidth = 48, tabHeight = 28) {
    const cut = Math.min(tabWidth / 4, tabHeight * .38)
    const tab = [[tabWidth, 0], [tabWidth, tabHeight - cut], [tabWidth - cut, tabHeight], [0, tabHeight]]
    return group(x, y, border(w, h) + trace(routePath(tab, 'straight'), .7) +
      text((tabWidth - cut / 2) / 2, tabHeight / 2, title, 17))
  }

  function startMark(x, y, size = 15) {
    const r = size / 2
    return paint(data(oval(x + r, y + r, r, r)), ink)
  }

  function endMark(x, y, size = 24) {
    const inset = size * .21
    return circle(x, y, size) + startMark(x + inset, y + inset, size - 2 * inset)
  }

  // Each field is [name, optional key mark, optional type].
  function entityTable(x, y, w, h, title, fields, highlight = false) {
    const row = h / (fields.length + 1.5), header = row * 1.5
    const nameX = fields.some(([, key]) => key) ? 43 : 13
    let table = box(0, 0, w, h)
    if (highlight) table += swipe(w * .29, header / 2 - 6, w * .42, 16)
    table += text(w / 2, header / 2, title, 21) + trace(move([0, header], [w, header]), .85)
    fields.forEach(([name, key, type], i) => {
      const center = header + (i + .5) * row
      if (key) table += text(13, center, key, 15, 'start')
      table += text(nameX, center, name, 17, 'start')
      if (type) table += text(w - 13, center, type, 15, 'end')
    })
    return group(x, y, table)
  }

  // The origin touches the entity. Direction points out along the connector.
  function crowsFoot(x, y, direction, cardinality, size = 16) {
    const directions = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }
    if (!Object.hasOwn(directions, direction)) throw new TypeError('Unknown relationship direction')
    const axis = directions[direction]
    const point = (u, v) => add(scale(axis, u * size), scale(normal(axis), v * size))
    const bar = u => trace(move(point(u, -.52), point(u, .52)), .88)
    if (cardinality === 'one') return group(x, y, bar(.49) + bar(.92))
    if (cardinality !== 'zeroOrMany' && cardinality !== 'many') throw new TypeError('Unknown cardinality')
    const fork = trace(move(point(0, -.62), point(1, 0)), .88) + trace(move(point(1, 0), point(0, .62)), .88)
    const [cx, cy] = point(1.52, 0)
    const limit = cardinality === 'many' ? bar(1.36) : circle(cx - size * .32, cy - size * .32, size * .64)
    return group(x, y, fork + limit)
  }

  return {
    box, rounded: (x, y, w, h, tone = 0) => round(x, y, w, h, tone, brush ? 15 : 10),
    pill: (x, y, w, h, tone = 1) => round(x, y, w, h, tone, Infinity),
    diamond, database, document, cloud, circle, sticky, frame, line, label, icon, text,
    phoneScreen, browserScreen, swimlane, lifeline, activationBar, sectionFrame,
    startMark, endMark, entityTable, crowsFoot
  }
}
