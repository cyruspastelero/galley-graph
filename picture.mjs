/** Everything Graph draws with. A picture ends up in somebody's docs, so nothing else may be in it. */
const LOOK = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'opacity']
const TAGS = new Map(Object.entries({
  svg: ['xmlns', 'width', 'height', 'viewBox', 'role'],
  title: [],
  style: [],
  g: ['transform', 'style', ...LOOK],
  path: ['d', ...LOOK],
  rect: ['x', 'y', 'width', 'height', ...LOOK],
  ellipse: ['cx', 'cy', 'rx', 'ry', ...LOOK],
  text: ['x', 'y', 'font-family', 'font-size', 'text-anchor', ...LOOK]
}).map(([tag, names]) => [tag, new Set(names)]))
const FONT = /^@font-face\{font-family:"[\w ]+";src:url\(data:font\/woff2;base64,[\w+/=]+\)\}$/
const WORDS = /^(?:[^&]|&(?:amp|lt|gt|quot|#39);)*$/
const TAG = /<(\/?)([a-z]+)((?: [a-zA-Z-]+="[^"<>]*")*)(\/?)>([^<]*)/y

const isPlain = (tag, attributes) => [...attributes.matchAll(/ ([a-zA-Z-]+)="([^"]*)"/g)].every(([, name, value]) =>
  TAGS.get(tag).has(name) && WORDS.test(value) && !/url|[\\@]/i.test(value))

export function isOurPicture(svg) {
  if (typeof svg !== 'string') return false
  const open = []
  TAG.lastIndex = 0
  while (TAG.lastIndex < svg.length) {
    const start = TAG.lastIndex
    const [whole, closes, tag, attributes, isEmpty, text] = TAG.exec(svg) ?? []
    if (!whole || !TAGS.has(tag) || !isPlain(tag, attributes)) return false
    if ((start === 0) !== (tag === 'svg' && !closes)) return false
    if (closes) {
      if (attributes || isEmpty || open.pop() !== tag) return false
    } else if (!isEmpty) open.push(tag)
    const inside = open.at(-1)
    if (!inside) return !text.trim() && TAG.lastIndex === svg.length
    if (text && !(inside === 'style' ? FONT.test(text) : WORDS.test(text))) return false
  }
  return false
}
