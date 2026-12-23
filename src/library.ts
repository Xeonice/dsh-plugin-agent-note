/**
 * The notes on disk: the user's own library, which only the user changes, and the notes agents keep in each
 * workspace. Every note is a Markdown file; pins and the workspaces to look in are the only other state.
 *
 * `ctx.fs` reads and saves text with version checks. It has no dates, folders or renames, so those use Node.
 */
import { constants, mkdirSync, realpathSync } from 'node:fs'
import { copyFile, link, mkdir, readFile, readdir, realpath, rename, rm, stat, unlink, utimes, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, parse, relative, sep } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { FsError, FsVersion } from '@deepseek-ai/dsh-fs'
import { dshPath } from '@deepseek-ai/dsh-home-paths'
import type {} from '@deepseek-ai/dsh-workspace'
import { MAX_NOTE_BYTES, MINE, NOTES_DIR, TRASH_DIR, isFolderName, isNoteName, type NoteChange, type NoteList, type NoteRow } from './shared.ts'
import { excerptOf, summaryOf, type Summary } from './summary.ts'

const PACKAGE = 'dsh-plugin-agent-note'

/** A request the library refuses. `code` tells the page which copy to show. */
export class NoteError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

/** A directory of notes: the user's library, or the notes directory of one workspace. */
export interface Shelf {
  /** {@link MINE}, or the workspace root. */
  readonly id: string
  readonly title: string
  /** Real path of the directory. */
  readonly dir: string
}

/** A note file inside its shelf. */
interface Place {
  readonly path: string
  readonly shelf: Shelf
  /** Path below the shelf, or below its trash. */
  readonly parts: readonly string[]
  readonly trashed: boolean
}

interface State {
  readonly pinned: readonly string[]
  /** Workspaces an agent wrote notes in. dsh does not list all of them, such as worktrees and those it was told to forget. */
  readonly roots: readonly string[]
}

type Summaries = Map<string, Summary & { readonly stamp: string }>

export class NoteLibrary {
  /** Real path of the user's library. */
  readonly root: string
  readonly #ctx: Context
  readonly #stateFile = dshPath('state', PACKAGE, 'index.json')
  #stateWrites: Promise<unknown> = Promise.resolve()
  /** Summaries by path, reused while the file keeps its date and size. */
  #summaries: Summaries = new Map()

  constructor(ctx: Context) {
    this.#ctx = ctx
    const root = dshPath('data', PACKAGE, 'notes')
    mkdirSync(root, { recursive: true })
    this.root = realpathSync.native(root)
  }

  /** Whether a real path is in the user's library, its trash included. */
  contains(path: string): boolean {
    return partsBelow(this.root, path) !== undefined
  }

  /** The user's library first, then every known workspace that has a notes directory. */
  async shelves(): Promise<Shelf[]> {
    const listed = this.#workspaces()
    const { roots } = await this.#state()
    const all = [...listed, ...roots.filter(root => !listed.some(item => item.root === root)).map(root => ({ root, title: basename(root) }))]
    const kept = await Promise.all(all.map(async ({ root, title }) => {
      const dir = await realpath(join(root, NOTES_DIR)).catch(() => undefined)
      return dir === undefined ? [] : [{ id: root, title, dir }]
    }))
    return [{ id: MINE, title: '', dir: this.root }, ...kept.flat()]
  }

  /** Keep showing the notes of a workspace, whether or not dsh lists it. */
  async remember(root: string): Promise<void> {
    await this.#update(state => state.roots.includes(root) ? state : { ...state, roots: [...state.roots, root] })
  }

  /** Every note, or those that mention `query`. */
  async list(query = ''): Promise<NoteList> {
    const needle = query.trim().toLowerCase()
    const shelves = await this.shelves()
    const pinned = new Set((await this.#state()).pinned)
    const folders: string[] = []
    const summaries: Summaries = new Map()
    const rows = await Promise.all(shelves.map(async (shelf) => {
      // One project's files must not keep the user from all the other notes; an unreadable library is worth an error.
      const entries = await readdir(shelf.dir, { recursive: true, withFileTypes: true }).catch(shelf.id === MINE ? ignoreMissing : () => undefined)
      return Promise.all((entries ?? []).map(async (entry) => {
        const path = join(entry.parentPath, entry.name)
        if (entry.isDirectory()) {
          const parts = partsBelow(shelf.dir, path) ?? []
          if (shelf.id === MINE && !parts.some(part => part.startsWith('.'))) folders.push(parts.join('/'))
          return undefined
        }
        const place = entry.isFile() ? placeIn(shelf, path) : undefined
        return place && this.#row(place, needle, pinned.has(path), summaries)
      }))
    }))
    if (needle === '') this.#summaries = summaries
    return {
      library: this.root,
      folders: folders.sort((a, b) => a.localeCompare(b)),
      workspaces: shelves.filter(shelf => shelf.id !== MINE).map(({ id, title }) => ({ root: id, title })),
      notes: rows.flat().filter(row => row !== undefined),
    }
  }

  /** @returns undefined when the file is gone, or does not mention `needle`. */
  async #row({ path, shelf, parts, trashed }: Place, needle: string, pinned: boolean, summaries: Summaries): Promise<NoteRow | undefined> {
    const info = await stat(path).catch(ignoreMissing)
    if (info === undefined) return undefined
    const stamp = `${info.mtimeMs}:${info.size}`
    const known = this.#summaries.get(path)?.stamp === stamp ? this.#summaries.get(path) : undefined
    let text: string | undefined
    // Larger files cannot be opened here, so only their names are listed and searched. The same goes for unreadable ones.
    if ((known === undefined || needle !== '') && info.size <= MAX_NOTE_BYTES) text = await readFile(path, 'utf8').catch(() => undefined)
    const summary = known ?? { ...summaryOf(text ?? ''), stamp }
    const isRead = known !== undefined || text !== undefined
    if (isRead) summaries.set(path, summary)
    const { name } = parse(path)
    // The user's files are named by date, which says nothing; agents choose the names of theirs.
    const title = summary.title || (shelf.id === MINE && isRead ? '' : name)
    const excerpt = needle === '' ? undefined : excerptOf(text ?? '', needle)
    if (needle !== '' && excerpt === undefined && !`${title}\n${name}`.toLowerCase().includes(needle)) return undefined
    return {
      path,
      shelf: shelf.id,
      folder: parts.slice(0, -1).join('/'),
      title,
      snippet: excerpt === undefined || excerpt === title ? summary.snippet : excerpt,
      updatedAt: info.mtimeMs,
      pinned,
      // Moving a file changes only this one of its dates.
      ...trashed ? { deletedAt: info.ctimeMs } : {},
    }
  }

  async read(path: string): Promise<{ text: string; version: string }> {
    const target = await this.#ctx.fs.resolve((await this.#place(path)).path)
    // Stat before reading: a change in between leaves an older version, which a later save then refuses.
    const info = await this.#ctx.fs.stat(target)
    if (info === undefined) throw new FsError(`"${path}" does not exist`, 'FS_NOT_FOUND')
    if ((info.size ?? 0) > MAX_NOTE_BYTES) throw new FsError(`"${path}" is larger than ${MAX_NOTE_BYTES} bytes`, 'FS_TOO_LARGE')
    return { text: await this.#ctx.fs.readText(target), version: info.version }
  }

  /** Save the user's edit against the version it started from; without one, only create. */
  async write(path: string, text: string, version: string | undefined): Promise<string> {
    const place = await this.#place(path)
    if (place.trashed) throw new NoteError(403, 'IN_TRASH', 'restore the note before editing it')
    const outcome = await this.#ctx.fs.writeText(
      await this.#ctx.fs.resolve(place.path),
      text,
      version === undefined ? { kind: 'createIfAbsent' } : { kind: 'replaceIfVersion', version: FsVersion(version) },
      undefined,
      // A Session's sandbox mode limits its agent. This is the user's own edit, so it only stays in its shelf.
      { mode: 'workspace-write', workspaceRoot: place.shelf.dir },
    )
    return outcome.version
  }

  /** @returns where the note is now, when the change moved it. */
  async change(change: NoteChange): Promise<{ path?: string }> {
    switch (change.kind) {
      case 'move': {
        const place = await this.#live(change.path)
        const folder = await this.#folder(change.folder)
        return { path: dirname(place.path) === folder ? place.path : await this.#move(place.path, join(folder, basename(place.path))) }
      }
      case 'pin': {
        const { path } = await this.#live(change.path)
        await this.#update(({ pinned, roots }) => ({ roots, pinned: [...pinned.filter(item => item !== path), ...change.pinned ? [path] : []] }))
        return {}
      }
      case 'trash': return { path: await this.#trash(await this.#live(change.path)) }
      case 'restore': {
        const { shelf, parts, path } = await this.#trashed(change.path)
        return { path: await this.#move(path, join(shelf.dir, ...parts)) }
      }
      case 'purge': {
        const places = await Promise.all(change.paths.map(path => this.#trashed(path)))
        await Promise.all(places.map(({ path }) => unlink(path).catch(ignoreMissing)))
        return {}
      }
      case 'createFolder': {
        await mkdir(join(this.root, folderName(change.name))).catch(refuseExisting)
        return {}
      }
      case 'renameFolder': return this.#renameFolder(await this.#subfolder(change.folder), folderName(change.name))
      case 'deleteFolder': return this.#deleteFolder(await this.#subfolder(change.folder))
    }
  }

  async #renameFolder(from: string, name: string): Promise<{}> {
    const to = join(dirname(from), name)
    const [source, existing] = await Promise.all([stat(from), stat(to).catch(ignoreMissing)])
    // The same directory means that only the case of its name changes.
    if (existing !== undefined && existing.ino !== source.ino) throw folderExists()
    await rename(from, to)
    await this.#update(({ pinned, roots }) => ({
      roots,
      pinned: pinned.map(path => partsBelow(from, path) === undefined ? path : join(to, relative(from, path))),
    }))
    return {}
  }

  async #deleteFolder(dir: string): Promise<{}> {
    const shelf = { id: MINE, title: '', dir: this.root }
    const files = async (): Promise<string[]> => (await readdir(dir, { recursive: true, withFileTypes: true }))
      .filter(entry => !entry.isDirectory()).map(entry => join(entry.parentPath, entry.name))
    for (const path of await files()) {
      const place = placeIn(shelf, path)
      if (place !== undefined) await this.#trash(place)
    }
    // Whatever else the user keeps there is not this plugin's to delete; hidden files are the system's own.
    if ((await files()).some(path => !basename(path).startsWith('.'))) {
      throw new NoteError(409, 'FOLDER_HAS_FILES', 'the folder also holds files that are not notes, so it was kept')
    }
    await rm(dir, { recursive: true })
    return {}
  }

  #trash({ path, shelf, parts }: Place): Promise<string> {
    return this.#move(path, join(shelf.dir, TRASH_DIR, ...parts))
  }

  /** Move a note, and its pin unless it goes to the trash. */
  async #move(from: string, to: string): Promise<string> {
    const path = await moveFile(from, to)
    await this.#update(({ pinned, roots }) => ({
      roots,
      pinned: pinned.flatMap(item => item !== from ? [item] : path.includes(`${sep}${TRASH_DIR}${sep}`) ? [] : [path]),
    }))
    return path
  }

  /** The note a page names. Links are followed first, so nothing outside the shelves can be reached. */
  async #place(path: string): Promise<Place> {
    if (isAbsolute(path)) {
      const real = this.#ctx.fs.processPath(await this.#ctx.fs.resolve(path))
      for (const shelf of await this.shelves()) {
        const place = placeIn(shelf, real)
        if (place !== undefined) return place
      }
    }
    throw new NoteError(400, 'NOT_A_NOTE', `"${path}" is not a note`)
  }

  async #live(path: string): Promise<Place> {
    const place = await this.#place(path)
    if (place.trashed) throw new NoteError(400, 'IN_TRASH', `"${path}" is in the trash`)
    return place
  }

  async #trashed(path: string): Promise<Place> {
    const place = await this.#place(path)
    if (!place.trashed) throw new NoteError(400, 'NOT_IN_TRASH', `"${path}" is not in the trash`)
    return place
  }

  /** Real path of an existing folder of the user's library. */
  async #folder(folder: string): Promise<string> {
    const names = folder === '' ? [] : folder.split('/')
    const dir = names.every(isFolderName) ? await realpath(join(this.root, ...names)).catch(ignoreMissing) : undefined
    if (dir === undefined || (dir !== this.root && !this.contains(dir))) throw new NoteError(404, 'NO_FOLDER', `no folder "${folder}"`)
    return dir
  }

  async #subfolder(folder: string): Promise<string> {
    const dir = await this.#folder(folder)
    if (dir === this.root) throw new NoteError(400, 'NO_FOLDER', 'name a folder')
    return dir
  }

  /** Workspaces dsh lists. A composition without the registry has only the remembered ones. */
  #workspaces(): { root: string; title: string }[] {
    return (this.#ctx.get('workspaceRegistry')?.list() ?? []).map(({ path, title }) => ({ root: path, title }))
  }

  /** Read again each time: another dsh on the same home may have changed it. */
  async #state(): Promise<State> {
    const text = await readFile(this.#stateFile, 'utf8').catch(ignoreMissing)
    try {
      const { pinned, roots } = JSON.parse(text ?? '{}') as { pinned?: unknown; roots?: unknown }
      return { pinned: strings(pinned), roots: strings(roots) }
    } catch {
      return { pinned: [], roots: [] }
    }
  }

  async #update(next: (state: State) => State): Promise<void> {
    const write = this.#stateWrites.then(async () => {
      const state = await this.#state()
      const changed = next(state)
      if (JSON.stringify(changed) === JSON.stringify(state)) return
      await mkdir(dirname(this.#stateFile), { recursive: true })
      const draft = `${this.#stateFile}.${process.pid}`
      await writeFile(draft, JSON.stringify(changed, null, 2))
      await rename(draft, this.#stateFile)
    })
    this.#stateWrites = write.catch(() => {})
    await write
  }
}

/** Path segments of `path` below `dir`, or undefined when it is not inside. */
function partsBelow(dir: string, path: string): string[] | undefined {
  const below = relative(dir, path)
  const parts = below.split(sep)
  return below === '' || isAbsolute(below) || parts[0] === '..' ? undefined : parts
}

/** The note at a real path, or undefined when the path is not a note of this shelf. */
function placeIn(shelf: Shelf, path: string): Place | undefined {
  const below = partsBelow(shelf.dir, path)
  if (below === undefined || !path.endsWith('.md')) return undefined
  const trashed = below[0] === TRASH_DIR
  const parts = trashed ? below.slice(1) : below
  // dsh writes through hidden temporary files, so a name with a leading dot is never a note.
  if (parts.length === 0 || parts.some(part => part.startsWith('.'))) return undefined
  if (shelf.id !== MINE && (parts.length > 1 || !isNoteName(parse(path).name))) return undefined
  return { path, shelf, parts, trashed }
}

/** Move a file without replacing another one, keeping its dates. A taken name gets a number. */
async function moveFile(from: string, to: string): Promise<string> {
  await mkdir(dirname(to), { recursive: true })
  const { name, ext } = parse(to)
  for (let count = 1; ; count += 1) {
    const path = count === 1 ? to : join(dirname(to), `${numbered(name, count)}${ext}`)
    try {
      // Unlike a rename, a link never replaces an existing file.
      await link(from, path).catch(async (error: NodeJS.ErrnoException) => {
        if (error.code === 'EEXIST' || error.code === 'ENOENT') throw error
        // Another volume, or a filesystem without links.
        const { atime, mtime } = await stat(from)
        await copyFile(from, path, constants.COPYFILE_EXCL)
        await utimes(path, atime, mtime)
      })
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue
      throw error
    }
    await unlink(from)
    return path
  }
}

/** A free variant of a taken name, short enough to stay a valid note name. */
export function numbered(name: string, count: number): string {
  return `${[...name].slice(0, 75).join('')}-${count}`
}

function folderName(name: unknown): string {
  if (!isFolderName(name)) throw new NoteError(400, 'BAD_FOLDER_NAME', 'this name cannot be used for a folder')
  return name
}

const folderExists = (): NoteError => new NoteError(409, 'FOLDER_EXISTS', 'a folder with this name already exists')

function refuseExisting(error: NodeJS.ErrnoException): never {
  throw error.code === 'EEXIST' ? folderExists() : error
}

function ignoreMissing(error: NodeJS.ErrnoException): undefined {
  if (error.code !== 'ENOENT') throw error
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter(item => typeof item === 'string') : []
}
