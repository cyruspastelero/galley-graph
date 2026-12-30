import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, readdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { isOurPicture } from './picture.mjs'
import { parseGraph } from './public/src/model.js'

export const ID = /^[a-z0-9][a-z0-9-]{0,63}$/
export class LibraryError extends Error {
  constructor(status, message) { super(message); this.status = status }
}
const versionOf = text => createHash('sha256').update(text).digest('hex').slice(0, 16)

const OPENING = '<metadata id="galley-graph">', CLOSING = '</metadata>'
const hide = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const reveal = text => text.replaceAll('&gt;', '>').replaceAll('&lt;', '<').replaceAll('&amp;', '&')

const plain = {
  ending: '.graph.json',
  write: graph => JSON.stringify(graph, null, 2) + '\n',
  read: parseGraph
}
/** The picture a doc shows, with the graph inside it, so there is one file and nothing to export again. */
const picture = {
  ending: '.graph.svg',
  write(graph, svg) {
    if (!isOurPicture(svg)) throw new LibraryError(400, 'The picture of this graph is missing or not a plain SVG.')
    return svg.replace(/^<svg [^>]*>/, opening => `${opening}${OPENING}${hide(JSON.stringify(graph))}${CLOSING}`) + '\n'
  },
  read(text) {
    const start = text.indexOf(OPENING), end = text.indexOf(CLOSING, start)
    if (start < 0 || end < 0) throw new Error('This picture has no graph inside it.')
    return parseGraph(reveal(text.slice(start + OPENING.length, end)))
  }
}

/** One file for each graph. A version is a hash of the text, so an edit made outside the app counts too. */
export function openLibrary({ folder: home, isDocs = false }) {
  const format = isDocs ? picture : plain
  const folder = isDocs ? join(home, 'assets') : home
  const hidden = join(home, '.galley-graph')
  const trash = isDocs ? join(hidden, 'trash') : join(home, 'trash')
  const pathOf = (id, place = folder) => join(place, id + format.ending)
  // A docs folder can come from somebody else, and a link in it could lead anywhere.
  const checkFolder = async place => {
    try {
      const [real, top] = await Promise.all([realpath(place), realpath(home)])
      if (real !== top && !real.startsWith(top + sep)) throw new LibraryError(403, `${place} is a link that leads out of the folder.`)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }
  const makeFolder = async place => {
    await checkFolder(place)
    await mkdir(place, { recursive: true })
    await checkFolder(place)
  }
  // Saves take turns, so checking the version and writing cannot be split by another save.
  let turn = Promise.resolve()
  const inTurn = work => {
    const result = turn.then(work)
    turn = result.catch(() => {})
    return result
  }
  const readText = async (id, place = folder) => {
    await checkFolder(place)
    try {
      if (!(await lstat(pathOf(id, place))).isFile()) throw new LibraryError(403, 'It is a link or a folder, not a file.')
      return await readFile(pathOf(id, place), 'utf8')
    } catch (error) {
      if (error.code === 'ENOENT') return null
      if (error instanceof LibraryError) throw error
      throw new Error(`Could not read ${pathOf(id, place)}: ${error.message}`, { cause: error })
    }
  }

  return {
    async list() {
      await makeFolder(folder)
      const ids = (await readdir(folder)).filter(name => name.endsWith(format.ending)).map(name => name.slice(0, -format.ending.length)).filter(id => ID.test(id))
      const graphs = [], broken = []
      await Promise.all(ids.map(async id => {
        try {
          const text = await readText(id)
          if (text === null) return
          const graph = format.read(text)
          graphs.push({ id, changed: (await lstat(pathOf(id))).mtimeMs, graph, title: graph.title })
        } catch (error) {
          broken.push({ file: id + format.ending, problem: error.message })
        }
      }))
      return { folder, isDocs, graphs: graphs.sort((a, b) => b.changed - a.changed), broken }
    },
    async read(id) {
      const text = await readText(id)
      if (text === null) throw new LibraryError(404, 'That graph is not in the folder any more.')
      try {
        return { graph: format.read(text), version: versionOf(text) }
      } catch (error) {
        throw new LibraryError(422, `${id}${format.ending} cannot be opened. ${error.message}`)
      }
    },
    save: (id, raw, version, svg) => inTurn(async () => {
      let text
      try {
        text = format.write(parseGraph(JSON.stringify(raw ?? null)), svg)
      } catch (error) {
        throw new LibraryError(400, error.message)
      }
      await makeFolder(folder)
      const old = await readText(id)
      if ((old === null ? null : versionOf(old)) !== version) throw new LibraryError(409, 'This graph was changed or deleted somewhere else.')
      // A crash halfway leaves the old file whole. "wx" never writes through a file or link that is already there.
      const part = join(folder, `.${randomUUID()}.part`)
      try {
        await writeFile(part, text, { flag: 'wx' })
        await rename(part, pathOf(id))
      } catch (error) {
        await rm(part, { force: true })
        throw new Error(`Could not save ${pathOf(id)}: ${error.message}`, { cause: error })
      }
      return { version: versionOf(text) }
    }),
    remove: id => inTurn(async () => {
      if (await readText(id) === null) throw new LibraryError(404, 'That graph is already gone.')
      await makeFolder(trash)
      if (isDocs) await writeFile(join(hidden, '.gitignore'), '*\n', { flag: 'wx' }).catch(error => { if (error.code !== 'EEXIST') throw error })
      await rename(pathOf(id), pathOf(id, trash))
      return {}
    }),
    restore: id => inTurn(async () => {
      if (await readText(id) !== null) throw new LibraryError(409, 'That graph is already in the folder.')
      if (await readText(id, trash) === null) throw new LibraryError(404, 'That graph is not in the trash.')
      await makeFolder(folder)
      await rename(pathOf(id, trash), pathOf(id))
      return {}
    })
  }
}
