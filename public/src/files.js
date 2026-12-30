import { wholeSvg } from './draw.js'
import { FONTS } from './model.js'
import { fontOf } from './lettering.js'

const FONT_FILES = Object.fromEntries(FONTS.map(font => [font, `/assets/fonts/${font.toLowerCase().replaceAll(' ', '-')}-latin-400-normal.woff2`]))

const fileName = (graph, ending) => `${graph.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'graph'}.${ending}`

function download(blob, name) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}

const styles = new Map()
/** Loads a font once. A failed load is tried again next time. */
function fontStyle(font) {
  if (!styles.has(font)) styles.set(font, loadStyle(font).catch(error => { styles.delete(font); throw error }))
  return styles.get(font)
}
async function loadStyle(font) {
  const response = await fetch(FONT_FILES[font])
  if (!response.ok) throw new Error(`Could not load the ${font} font (${response.status}).`)
  const bytes = new Uint8Array(await response.arrayBuffer())
  const text = Array.from(bytes, byte => String.fromCharCode(byte)).join('')
  return `@font-face{font-family:"${font}";src:url(data:font/woff2;base64,${btoa(text)})}`
}

// The font travels inside the file, so the drawing looks the same everywhere.
export const svgText = async (graph, tools) => wholeSvg(graph, tools, { style: await fontStyle(fontOf(graph)) })

async function pngBlob(graph, tools) {
  const picture = new Image()
  picture.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(await svgText(graph, tools))}`
  await picture.decode()
  const scale = Math.min(2, 8000 / Math.max(picture.width, picture.height))
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(picture.width * scale), height: Math.round(picture.height * scale) })
  const context = canvas.getContext('2d')
  context.drawImage(picture, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('The browser could not make the picture.')), 'image/png'))
}

export const saveFile = graph => download(new Blob([JSON.stringify(graph, null, 2)], { type: 'application/json' }), fileName(graph, 'graph.json'))
export const saveSvg = async (graph, tools) => download(new Blob([await svgText(graph, tools)], { type: 'image/svg+xml' }), fileName(graph, 'svg'))
export const savePng = async (graph, tools) => download(await pngBlob(graph, tools), fileName(graph, 'png'))
// Safari only allows this when the promise is handed over during the click.
export const copyPng = (graph, tools) => navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob(graph, tools) })])
