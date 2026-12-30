const PEN_LETTERS = {
  fine: { font: 'Patrick Hand', size: 19 }, brush: { font: 'Shantell Sans', size: 15.5 }, pencil: { font: 'Kalam', size: 17.5 }
}
const LINE = 1.22

export const fontOf = graph => graph.font ?? PEN_LETTERS[graph.pen].font
export const penFont = graph => PEN_LETTERS[graph.pen].font
export const sizeOf = (graph, part) => part.size ?? PEN_LETTERS[graph.pen].size

function breakWord(word, width, size, font, measure) {
  const parts = ['']
  for (const letter of word) {
    if (parts.at(-1) && measure(parts.at(-1) + letter, size, font) > width) parts.push('')
    parts[parts.length - 1] += letter
  }
  return parts
}

export function wrap(text, width, size, font, measure) {
  return text.split('\n').flatMap(paragraph => {
    const lines = ['']
    for (const word of paragraph.split(' ')) {
      const joined = lines.at(-1) ? `${lines.at(-1)} ${word}` : word
      if (measure(joined, size, font) <= width) lines[lines.length - 1] = joined
      else {
        const parts = breakWord(word, width, size, font, measure)
        if (lines.at(-1)) lines.push(...parts)
        else lines.splice(-1, 1, ...parts)
      }
    }
    return lines
  })
}

// Where words and an icon may go, in the shape's own coordinates.
export function contentBox({ kind, w, h }) {
  const inset = (left, top, right = left, bottom = top) => ({ x: left, y: top, w: w - left - right, h: h - top - bottom })
  switch (kind) {
    case 'diamond': return inset(w * .2, h * .2)
    case 'circle': return inset(w * .14, h * .14)
    case 'database': return inset(10, Math.min(h * .32, 26), 10, 8)
    case 'document': return inset(10, 8, 10, 16)
    case 'cloud': return inset(w * .14, h * .22, w * .14, h * .08)
    case 'phone': return inset(12, h * .1)
    case 'browser': return inset(12, Math.min(h * .2, w * .16, 26) + 6, 12, 8)
    case 'text': case 'icon': return inset(2, 2)
    default: return inset(10, 8)
  }
}

export function layLabel(graph, node, measure) {
  const box = contentBox(node), size = sizeOf(graph, node)
  const lines = node.label ? wrap(node.label, box.w, size, fontOf(graph), measure) : []
  const textHeight = lines.length * size * LINE
  const gap = node.icon && lines.length ? 6 : 0
  const iconSize = !node.icon ? 0 : node.kind === 'icon' ? Math.max(12, Math.min(box.w, box.h - textHeight - gap)) : node.iconSize
  const total = iconSize + gap + textHeight
  const top = box.y + (box.h - total) / 2
  return {
    size, total, box, lines, center: box.x + box.w / 2,
    icon: { x: box.x + (box.w - iconSize) / 2, y: top, size: iconSize },
    lineAt: i => top + iconSize + gap + (i + .5) * size * LINE
  }
}

// Grows a shape until its words fit. It never shrinks one a person has sized.
export function fitNode(graph, node, measure) {
  if (node.kind === 'frame') return node
  const size = sizeOf(graph, node)
  const longest = Math.max(0, ...node.label.split(/\s+/).map(word => measure(word, size, fontOf(graph))))
  const isEven = node.kind === 'circle' || node.kind === 'diamond'
  let next = node
  while (contentBox(next).w < longest && next.w < 600) next = { ...next, w: next.w + 10, h: isEven ? next.h + 6 : next.h }
  while (layLabel(graph, next, measure).total > contentBox(next).h && next.h < 4000) next = { ...next, h: next.h + 10, w: isEven ? next.w + 10 : next.w }
  return next
}
