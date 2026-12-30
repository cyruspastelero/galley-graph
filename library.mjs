import { createHash } from 'node:crypto'
import { access, mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseGraph } from './public/src/model.js'

const ENDING = '.graph.json'
export const ID = /^g[a-z0-9]{1,23}$/
export class LibraryError extends Error {
  constructor(status, message) { super(message); this.status = status }
}
const versionOf = text => createHash('sha256').update(text).digest('hex').slice(0, 16)

/** One file for each graph. A version is a hash of the text, so an edit made outside the app counts too. */
export function openLibrary(folder) {
  const trash = join(folder, 'trash')
  const pathOf = (id, place = folder) => join(place, id + ENDING)
  // Saves take turns, so checking the version and writing cannot be split by another save.
  let turn = Promise.resolve()
  const inTurn = work => {
    const result = turn.then(work)
    turn = result.catch(() => {})
    return result
  }
  const readText = async id => {
    try {
      return await readFile(pathOf(id), 'utf8')
    } catch (error) {
      if (error.code === 'ENOENT') return null
      throw new Error(`Could not read ${pathOf(id)}: ${error.message}`, { cause: error })
    }
  }

  return {
    async list() {
      await mkdir(folder, { recursive: true })
      const ids = (await readdir(folder)).filter(name => name.endsWith(ENDING)).map(name => name.slice(0, -ENDING.length)).filter(id => ID.test(id))
      const graphs = [], broken = []
      await Promise.all(ids.map(async id => {
        const text = await readText(id)
        if (text === null) return
        try {
          const graph = parseGraph(text)
          graphs.push({ id, changed: (await stat(pathOf(id))).mtimeMs, graph, title: graph.title })
        } catch (error) {
          broken.push({ file: id + ENDING, problem: error.message })
        }
      }))
      return { folder, graphs: graphs.sort((a, b) => b.changed - a.changed), broken }
    },
    async read(id) {
      const text = await readText(id)
      if (text === null) throw new LibraryError(404, 'That graph is not in the folder any more.')
      try {
        return { graph: parseGraph(text), version: versionOf(text) }
      } catch (error) {
        throw new LibraryError(422, `${id}${ENDING} cannot be opened. ${error.message}`)
      }
    },
    save: (id, raw, version) => inTurn(async () => {
      let text
      try {
        text = JSON.stringify(parseGraph(JSON.stringify(raw ?? null)), null, 2) + '\n'
      } catch (error) {
        throw new LibraryError(400, error.message)
      }
      const old = await readText(id)
      if ((old === null ? null : versionOf(old)) !== version) throw new LibraryError(409, 'This graph was changed or deleted somewhere else.')
      await mkdir(folder, { recursive: true })
      // A crash halfway leaves the old file whole.
      await writeFile(`${pathOf(id)}.part`, text)
      await rename(`${pathOf(id)}.part`, pathOf(id))
      return { version: versionOf(text) }
    }),
    remove: id => inTurn(async () => {
      if (await readText(id) === null) throw new LibraryError(404, 'That graph is already gone.')
      await mkdir(trash, { recursive: true })
      await rename(pathOf(id), pathOf(id, trash))
      return {}
    }),
    restore: id => inTurn(async () => {
      if (await readText(id) !== null) throw new LibraryError(409, 'That graph is already in the folder.')
      try {
        await access(pathOf(id, trash))
      } catch {
        throw new LibraryError(404, 'That graph is not in the trash.')
      }
      await rename(pathOf(id, trash), pathOf(id))
      return {}
    })
  }
}
