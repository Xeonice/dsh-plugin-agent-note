/**
 * The notes on disk: the user's own library, and the notes agents keep in each workspace. Every note is a Markdown
 * file, with its pictures and its margin beside it; pins and the workspaces to look in are the only other state. The
 * pages and the agents' tools both change notes through here.
 *
 * `ctx.fs` reads and saves text with version checks. It has no dates, folders or renames, so those use Node.
 */
import { isUtf8 } from 'node:buffer'
import { createHash } from 'node:crypto'
import { constants, mkdirSync, realpathSync, type Dirent } from 'node:fs'
import { copyFile, link, mkdir, readFile, readdir, realpath, rename, rm, stat, unlink, utimes } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { FsError, FsVersion, type FsEditRequest, type FsTarget } from '@deepseek-ai/dsh-fs'
import { dshPath } from '@deepseek-ai/dsh-home-paths'
import type { SandboxExecutionPolicy } from '@deepseek-ai/dsh-sandbox'
import type {} from '@deepseek-ai/dsh-workspace'
import { answerThread, askInThreads, passageIn, type Answer } from '../../../../md-comments/src/shared-with-plugins/host/thread-changes.ts'
import { Refusal, readMarkdown } from '../../../../md-editor/src/shared-with-plugins/host/http.ts'
import { ignoreMissing, replaceFile, textIn } from './files.ts'
import { imagesIn, mapImages, unescaped } from '../../both/images.ts'
import { Margins, changeMargin, noteOfMargin, type KeptMargin, type Update } from './margin.ts'
import { merge } from './merge.ts'
import {
  IMAGES_DIR, IMAGE_TYPES, MAX_IMAGE_BYTES, MAX_NOTE_BYTES, MINE, NOTES_DIR, TRASH_DIR, decoded, imageAddress, imageNameOf, isFolderName, isNoteName,
  isUnanswered, isWaiting, newNotePath, notePath, type Margin, type MarginChange, type MarginNow, type Message, type Moved, type NoteChange, type NoteList, type NoteRow,
} from '../../both/contract.ts'
import { excerptOf, summaryOf, type Summary } from '../../both/summary.ts'

const PACKAGE = 'dsh-plugin-agent-note'

/** A directory of notes: the user's library, or the notes directory of one workspace. */
export interface Shelf {
  /** {@link MINE}, or the workspace root. */
  readonly id: string
  readonly title: string
  /** Real path of the directory. */
  readonly dir: string
}

/** The agent that makes a change. Without one, the user makes it on a page. */
export interface NoteAgent {
  readonly session: string
  /** What its Session may write by itself. Read-only Sessions do not get here. */
  readonly policy: SandboxExecutionPolicy
}

/** What a change to a note's text left. */
export interface Saved {
  readonly path: string
  readonly version: FsVersion
  readonly operation: 'create' | 'update'
  /** In how many places a passage was replaced. */
  readonly count?: number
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
  /** Notes of agents that the user has opened. What agents change in the others is nothing the user could miss. */
  readonly opened: readonly string[]
  /**
   * Where what was at a path has gone, those that went last at the end. A conversation names a note by the path it had
   * then. What is said of a folder goes for all that was in it, unless something is said of that itself.
   */
  readonly moved: readonly Moved[]
}

/** What a note said, and what it would have said without the changes of agents. */
interface Settled {
  readonly text: string
  readonly before: string
}

/** How many of them are remembered for a note, which is how many times the user can take changes back and undo that. */
const MOST_SETTLED = 20

/** For how many paths it is remembered where what was there has gone. */
const MOST_MOVED = 1000

/**
 * Goes with the state of this form. Until 0.3.0 each move was put down as it was made, so that several of them could lead
 * to where a note is. That version also drops this from the file when it writes to it.
 */
const FORM = 2

type Summaries = Map<string, Summary & { readonly stamp: string }>

export class NoteLibrary {
  /** Real path of the user's library. */
  readonly root: string
  readonly #link = dshPath('data', PACKAGE, 'notes')
  readonly #ctx: Context
  readonly #stateFile = dshPath('state', PACKAGE, 'index.json')
  #stateWrites: Promise<unknown> = Promise.resolve()
  /** Moves that are not put down in the state yet. */
  readonly #moving = new Set<Promise<unknown>>()
  readonly #margins = new Margins()
  readonly #mine: Shelf
  /** As they were looked up last. */
  #shelves: readonly Shelf[]
  #isLookedUp = false
  /** What notes said before the user took changes of agents back, the last one first. An undo makes them say it again. */
  readonly #settled = new Map<string, readonly Settled[]>()
  /** Summaries by path, reused while the file keeps its date and size. */
  #summaries: Summaries = new Map()

  constructor(ctx: Context) {
    this.#ctx = ctx
    mkdirSync(this.#link, { recursive: true })
    this.root = realpathSync.native(this.#link)
    this.#mine = { id: MINE, title: '', dir: this.root }
    this.#shelves = [this.#mine]
  }

  /** Whether a real path is in the user's library, its trash included. */
  contains(path: string): boolean {
    return partsBelow(this.root, path) !== undefined
  }

  /** The note at a real path, as far as its shelf was looked up before. */
  known(path: string): { readonly trashed: boolean } | undefined {
    for (const shelf of this.#shelves) {
      const place = placeIn(shelf, path)
      if (place !== undefined) return place
    }
    return undefined
  }

  /** Whether a real path is the margin of a note, as far as its shelf was looked up before. */
  isMargin(path: string): boolean {
    const note = noteOfMargin(path)
    return note !== undefined && this.known(note) !== undefined
  }

  /** The user's library first, then every known workspace that has a notes directory. */
  async shelves(): Promise<readonly Shelf[]> {
    const listed = this.#workspaces()
    const { roots } = await this.#state()
    const all = [...listed, ...roots.filter(root => !listed.some(item => item.root === root)).map(root => ({ root, title: basename(root) }))]
    const kept = await Promise.all(all.map(async ({ root, title }) => {
      const dir = await realpath(join(root, NOTES_DIR)).catch(() => undefined)
      return dir === undefined ? [] : [{ id: root, title, dir }]
    }))
    this.#isLookedUp = true
    return this.#shelves = [this.#mine, ...kept.flat()]
  }

  /** Have the shelves looked up for what goes by them: once, and again when a path looks like a note of a workspace that is new. */
  async ready(path: string): Promise<void> {
    const isNew = path.replaceAll(sep, '/').includes(`/${NOTES_DIR}/`) && this.known(path) === undefined && !this.isMargin(path)
    if (!this.#isLookedUp || isNew) await this.shelves()
  }

  /** Whether a real path is one the user could have a new note at: they may have it open, and it gets a file only with its text. */
  async isFree(path: string): Promise<boolean> {
    const place = placeIn(this.#mine, path)
    return place?.trashed === false && await stat(path).catch(ignoreMissing) === undefined && await stat(dirname(path)).catch(ignoreMissing) !== undefined
  }

  /** Keep showing the notes of a workspace, whether or not dsh lists it. Nothing is kept of one without notes. */
  async remember(root: string): Promise<void> {
    if (await stat(join(root, NOTES_DIR)).catch(() => undefined) === undefined) return
    await this.#update(state => state.roots.includes(root) ? state : { ...state, roots: [...state.roots, root] })
  }

  /** Every note, or those that mention `query`. */
  async list(query = ''): Promise<NoteList> {
    const needle = query.trim().toLowerCase()
    const shelves = await this.shelves()
    const pinned = new Set((await this.#state()).pinned)
    /** Notes that have a margin. */
    const written = new Set<string>()
    const folders: string[] = []
    const summaries: Summaries = new Map()
    const rows = await Promise.all(shelves.map(async (shelf) => {
      // One project's files must not keep the user from all the other notes; an unreadable library is worth an error.
      const entries = await entriesBelow(shelf.dir).catch(shelf.id === MINE ? ignoreMissing : () => undefined) ?? []
      for (const { name, parentPath } of entries) {
        const note = noteOfMargin(join(parentPath, name))
        if (note !== undefined) written.add(note)
      }
      return Promise.all(entries.map(async (entry) => {
        const path = join(entry.parentPath, entry.name)
        if (entry.isDirectory()) {
          const parts = partsBelow(shelf.dir, path) ?? []
          if (shelf.id === MINE && !parts.some(part => part.startsWith('.'))) folders.push(parts.join('/'))
          return undefined
        }
        const place = entry.isFile() ? placeIn(shelf, path) : undefined
        const row = await (place && this.#row(place, needle, pinned.has(path), summaries))
        return row === undefined || !written.has(path) ? row : { ...row, ...await this.#turnsIn(path) }
      }))
    }))
    if (needle === '') this.#summaries = summaries
    const notes = rows.flat().filter(row => row !== undefined)
    // A note that is gone from the rows because of one of them would seem to be nowhere.
    await Promise.allSettled(this.#moving)
    // Another program may have put a note where one had gone from, or into a folder of the same name.
    const moved = await withoutMovesFrom((await this.#state()).moved, notes.map(({ path }) => path))
    return {
      library: this.root,
      libraryLink: this.#link,
      folders: folders.sort((a, b) => a.localeCompare(b)),
      workspaces: shelves.filter(shelf => shelf.id !== MINE).map(({ id, title }) => ({ root: id, title })),
      notes,
      moved: moved.toSorted((a, b) => b.from.length - a.from.length),
    }
  }

  async #during<T>(move: Promise<T>): Promise<T> {
    this.#moving.add(move)
    try {
      return await move
    } finally {
      this.#moving.delete(move)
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

  /** Where the note is by now that had this path, which may be one from long ago. */
  async whereIs(path: string, workspaceRoot: string): Promise<string> {
    const real = this.#ctx.fs.processPath(await this.#ctx.fs.resolve(path, { cwd: workspaceRoot }))
    await Promise.allSettled(this.#moving)
    const { moved } = await this.#state()
    // On some disks the folder can have its name in another case since the note went from there, and so has the real path.
    const written = movedTo(resolve(workspaceRoot, path), this.#link, this.root)
    // Another one may be at the path since, written with a tool this plugin does not hear of.
    for (const place of [real, followed(moved, written)]) if (await stat(place).catch(ignoreMissing) !== undefined) return place
    return followed(moved, real)
  }

  /** What a list calls a note. */
  async titleOf(path: string): Promise<string> {
    return (await this.#row(await this.#place(path), '', false, new Map()))?.title ?? ''
  }

  /** What there is to see to beside a note, and for whom. */
  async #turnsIn(path: string): Promise<Pick<NoteRow, 'waiting' | 'unanswered' | 'changed'>> {
    const { threads, before }: KeptMargin = await this.#margins.read(path).catch(() => ({ threads: [] }))
    const [waiting, unanswered] = [threads.filter(isWaiting).length, threads.filter(isUnanswered).length]
    return { ...waiting === 0 ? {} : { waiting }, ...unanswered === 0 ? {} : { unanswered }, ...before === undefined ? {} : { changed: true } }
  }

  /** Read a note for the user, who knows what it says from then on. */
  async read(path: string): Promise<{ text: string; version: string }> {
    const place = await this.#place(path)
    // First, as a move that comes after the note was read is one of this note.
    const { moved } = await this.#state()
    const note = await readMarkdown(this.#ctx.fs, await this.#ctx.fs.resolve(place.path))
    // One had gone from here before, so this is another, written with a tool this plugin does not hear of.
    const isAnother = moved.some(({ from }) => isAt(place.path, from))
    const isOpened = place.shelf.id !== MINE && !place.trashed
    if (isAnother || isOpened) await this.#update(async state => ({
      ...state,
      opened: isOpened && !state.opened.includes(place.path) ? [...state.opened, place.path] : state.opened,
      moved: isAnother ? await withoutMovesFrom(state.moved, [place.path]) : state.moved,
    }))
    return note
  }

  /** What is beside a note, and the version of the note that goes with. */
  async margin(path: string): Promise<MarginNow> {
    const note = (await this.#place(path)).path
    return this.#margins.during(note, async () => {
      const margin = await this.#margins.read(note)
      const text = margin.before === undefined ? undefined : await textIn(note)
      return { ...shown(text === undefined ? margin : caughtUp(margin, text)), ...await this.#versionOf(note) }
    })
  }

  /** Change what is beside a note, for the user. */
  async changeMargin(path: string, change: MarginChange): Promise<MarginNow & { id?: string }> {
    try {
      return await this.#changeMargin(path, change)
    } catch (error: unknown) {
      if ((error as { code?: unknown }).code !== 'ENOENT') throw error
      // An agent may have moved it, or be about to, and the page has not heard of that yet.
      await Promise.allSettled(this.#moving)
      const now = followed((await this.#state()).moved, path)
      if (now === path) throw error
      return this.#changeMargin(now, change)
    }
  }

  async #changeMargin(path: string, change: MarginChange): Promise<MarginNow & { id?: string }> {
    const note = await this.#noted(path)
    return this.#margins.during(note, async (update) => {
      // It may have been moved while this waited for its turn.
      await stat(note)
      const now = await this.#versionOf(note)
      // What an agent has changed since is still to be seen.
      if (change.kind === 'accept' && now.version !== change.version) throw new Refusal(409, 'NOT_LATEST', 'the note has changed since')
      let id: string | undefined
      const margin = await update((margin) => {
        if (change.kind === 'accept') {
          this.#settled.delete(note)
          return withoutBefore(margin)
        }
        const changed = changeMargin(margin, change)
        id = changed.id
        return changed.margin
      })
      const text = margin.before === undefined ? undefined : await textIn(note)
      return { ...shown(text === undefined ? margin : caughtUp(margin, text)), ...now, ...id === undefined ? {} : { id } }
    })
  }

  async #versionOf(note: string): Promise<{ version?: string }> {
    const info = await this.#ctx.fs.stat(await this.#ctx.fs.resolve(note))
    return info === undefined ? {} : { version: info.version }
  }

  /**
   * Answer a comment for an agent.
   * @param seen - what the agent has read of it.
   * @returns how many are left to answer.
   */
  async answer(path: string, thread: string, answer: Omit<Answer, 'session'>, seen: readonly Message[], by: NoteAgent): Promise<number> {
    const { threads } = await this.#margins.update(await this.#noted(path, by), margin => ({ ...margin, threads: answerThread(margin.threads, thread, { ...answer, session: by.session }, seen) }))
    return threads.filter(isUnanswered).length
  }

  /**
   * Leave a question of an agent beside a note that agents keep. That the note is with another conversation, or is to be,
   * is up to the user.
   * @param passage - what it is about, as the Markdown says it; without one, the whole note.
   */
  async ask(path: string, question: Omit<Answer, 'session' | 'outcome'>, passage: string | undefined, by: NoteAgent): Promise<string> {
    const place = await this.live(path, by)
    if (place.shelf.id === MINE) throw new Refusal(403, 'NOT_YOURS', `"${path}" is one of the user's own notes`)
    const { text } = await readMarkdown(this.#ctx.fs, await this.#ctx.fs.resolve(place.path))
    const anchor = passage === undefined ? undefined : passageIn(text, passage)
    if (passage !== undefined && anchor === undefined) throw new Refusal(404, 'NO_PASSAGE', 'the note does not say this')
    let id = ''
    await this.#margins.update(place.path, async (margin) => {
      // It may have been moved in the meantime.
      await stat(place.path)
      const asked = askInThreads(margin.threads, { ...question, session: by.session }, anchor)
      id = asked.id
      return { ...margin, threads: asked.threads }
    })
    return id
  }

  /** Real path of a note with a file, which is not in the trash. */
  async #noted(path: string, by?: NoteAgent): Promise<string> {
    const place = await this.live(path, by)
    await stat(place.path)
    return place.path
  }

  /**
   * An agent has changed a note, or written a new one. Until the user has seen it, the note's text without that
   * is kept in its margin.
   * @param before - what the note said, or undefined for a new one.
   */
  async changedByAgent(path: string, before: string | undefined, after: string, update: Update = next => this.#margins.update(path, next)): Promise<void> {
    if (before === undefined) {
      // What is left there is of another note, which had the same name.
      this.#settled.delete(path)
      await update(() => ({ threads: [] }))
      return this.#update(async state => ({ ...state, opened: state.opened.filter(item => item !== path), moved: await withoutMovesFrom(state.moved, [path]) }))
    }
    if (this.contains(path) || (await this.#state()).opened.includes(path)) await update((margin) => {
      const kept = caughtUp(margin, before)
      return withBefore(kept, kept.before ?? before, after)
    })
  }

  /** Replace a note's text, or a passage of it, against the version the change started from; without one, only create. */
  async write(path: string, change: string | FsEditRequest, version: string | undefined, by?: NoteAgent): Promise<Saved> {
    const place = await this.#place(path, by)
    if (place.trashed) throw new Refusal(403, 'IN_TRASH', `"${path}" is in the trash`)
    // A Session's sandbox covers its own workspace only, but this is a note the user has here: it stays in its shelf.
    return this.#save(await this.#ctx.fs.resolve(place.path), change, version, { mode: 'workspace-write', workspaceRoot: place.shelf.dir }, by)
  }

  /** Start a note in a folder of the user's library. */
  async create(folder: string, text: string, by: NoteAgent): Promise<Saved> {
    return this.write(newNotePath(await this.#folder(folder), '', new Date()), text, undefined, by)
  }

  /** Write the note an agent keeps in its workspace under a name. The workspace need not have notes yet. */
  async writeNamed(root: string, name: string, text: string, version: string | undefined, by: NoteAgent): Promise<Saved> {
    const saved = await this.#save(await this.#ctx.fs.resolve(notePath(name), { cwd: root }), text, version, by.policy, by)
    // The note is written; failing to list its workspace later is no reason to report otherwise.
    await this.remember(root).catch((error: unknown) => { this.#ctx.logger.warn('agent-note: %s', error) })
    return saved
  }

  /** Every edit of a note comes through here, the user's and the agents'. */
  async #save(target: FsTarget, change: string | FsEditRequest, version: string | undefined, policy: SandboxExecutionPolicy, by: NoteAgent | undefined): Promise<Saved> {
    const { fs } = this.#ctx
    if (await this.#sizeAfter(target, change) > MAX_NOTE_BYTES) throw new FsError(`a note can have at most ${MAX_NOTE_BYTES} bytes`, 'FS_TOO_LARGE')
    const path = fs.processPath(target)
    if (typeof change !== 'string' && version === undefined) throw new FsError(`read "${path}" before changing it`, 'FS_NOT_OBSERVED')
    return this.#margins.during(path, async (update) => {
      const { before, after, version: saved, operation } = typeof change === 'string'
        ? await fs.writeText(target, change, version === undefined ? { kind: 'createIfAbsent' } : { kind: 'replaceIfVersion', version: FsVersion(version) }, undefined, policy)
        : { ...await fs.editText(target, change, { version: FsVersion(version!) }, undefined, policy), operation: 'update' as const }
      try {
        if (by === undefined && operation === 'create') await this.#update(async state => ({ ...state, moved: await withoutMovesFrom(state.moved, [path]) }))
        if (by !== undefined && (before !== null || operation === 'create')) await this.changedByAgent(path, before ?? undefined, after, update)
        // The text without the agents' changes gets what the user has changed as well.
        else if (by === undefined && before !== null) await update((margin) => {
          const kept = caughtUp(margin, before)
          const next = this.#settled.get(path)?.find(({ text }) => text === after)?.before ?? (kept.before === undefined ? undefined : merge(before, after, kept.before))
          if (next === undefined) return kept
          // An undo would find what the agent wrote, and take it for the user's own.
          if (kept.before !== undefined && merge(after, before, next) !== kept.before) this.#settle(path, { text: before, before: kept.before })
          return withBefore(kept, next, after)
        })
      } catch (error: unknown) {
        // The note is saved, and a margin that cannot be is no reason to report otherwise.
        this.#ctx.logger.warn('agent-note: %s', error)
      }
      return { path, version: saved, operation, ...typeof change === 'string' ? {} : { count: change.replaceAll ? countOf(before!, change.oldString) : 1 } }
    })
  }

  /** Remember what a note said, before the user took changes of agents back or wrote over them. */
  #settle(path: string, said: Settled): void {
    this.#settled.set(path, [said, ...(this.#settled.get(path) ?? []).filter(({ text }) => text !== said.text)].slice(0, MOST_SETTLED))
  }

  async #sizeAfter(target: FsTarget, change: string | FsEditRequest): Promise<number> {
    if (typeof change === 'string') return Buffer.byteLength(change)
    const growth = Buffer.byteLength(change.newString) - Buffer.byteLength(change.oldString)
    if (growth <= 0 || change.oldString === '') return 0
    const { text } = await readMarkdown(this.#ctx.fs, target)
    const matches = change.replaceAll ? countOf(text.replaceAll('\r\n', '\n'), change.oldString) : 1
    return Buffer.byteLength(text) + matches * growth
  }

  /**
   * Keep a picture for a note, whether or not the note has a file yet.
   * @returns the address that shows it in that note.
   */
  async addImage(path: string, data: Buffer, by?: NoteAgent): Promise<{ address: string }> {
    const { shelf, parts } = await this.live(path, by)
    const name = await storeImage(shelf, data)
    if (name === undefined) throw new Refusal(415, 'NOT_AN_IMAGE', 'only PNG, JPEG, GIF and WebP pictures can be added')
    return { address: imageAddress(name, parts.length - 1) }
  }

  /** The picture an address in a note leads to. */
  async image(path: string, address: string): Promise<{ data: Buffer; type: string }> {
    const { shelf } = await this.#place(path)
    const name = imageNameOf(address)
    const file = name === undefined ? undefined : await imageFile(shelf, name)
    if (file === undefined) throw new Refusal(404, 'NO_IMAGE', `no picture at "${address}"`)
    return { data: await readFile(file), type: IMAGE_TYPES[extname(name!).slice(1).toLowerCase()]! }
  }

  /** @returns where the note is now, when the change moved it, or how many notes went to the trash with their folder. */
  async change(change: NoteChange, by?: NoteAgent): Promise<{ path?: string; trashed?: number }> {
    switch (change.kind) {
      case 'move': {
        const place = await this.live(change.path, by)
        const folder = await this.#folder(change.folder)
        return { path: dirname(place.path) === folder ? place.path : await this.#moveTo(folder, place) }
      }
      case 'pin': {
        const { path } = await this.live(change.path, by)
        await this.#update(state => ({ ...state, pinned: [...state.pinned.filter(item => item !== path), ...change.pinned ? [path] : []] }))
        return {}
      }
      case 'trash': {
        const place = await this.live(change.path, by)
        await this.#mayGo([place], by)
        return { path: await this.#trash(place) }
      }
      case 'restore': {
        const { shelf, parts, path } = await this.#trashed(change.path, by)
        const back = join(shelf.dir, ...parts)
        // For one that is gone for good, no folder is made.
        await stat(path)
        return { path: await this.#move(path, await placeAt(back)) }
      }
      case 'purge': {
        /** By the directory of their shelf, as each time takes a look at all of its notes. */
        const images = new Map<string, Set<string>>()
        await Promise.all((await Promise.all(change.paths.map(path => this.#trashed(path)))).map(({ path, shelf }) => this.#margins.during(path, async () => {
          const names = imagesIn(await readNote(path))
          images.set(shelf.dir, new Set([...images.get(shelf.dir) ?? [], ...names]))
          await unlink(path).catch(ignoreMissing)
          await this.#margins.drop(path)
        })))
        for (const [dir, names] of images) await dropImages(dir, names)
        return {}
      }
      case 'createFolder': {
        const path = join(this.root, folderName(change.name))
        await mkdir(path).catch(refuseExisting)
        // It is not the one that had the name before, and what is new in it stays there.
        await this.#update(async state => ({ ...state, moved: await withoutMovesFrom(state.moved, [path]) }))
        return {}
      }
      case 'renameFolder': {
        const [folder, name] = [await this.#subfolder(change.folder), folderName(change.name)]
        return this.#during(this.#margins.alone(() => this.#renameFolder(folder, name)))
      }
      case 'deleteFolder': return this.#deleteFolder(await this.#subfolder(change.folder), by)
    }
  }

  async #renameFolder(from: string, name: string): Promise<{}> {
    const to = join(dirname(from), name)
    if (to === from) return {}
    const [source, existing] = await Promise.all([stat(from), stat(to).catch(ignoreMissing)])
    // The same directory means that only the case of its name changes.
    if (existing !== undefined && existing.ino !== source.ino) throw folderExists()
    await rename(from, to)
    const notes = await notesBelow(to)
    await this.#update(async (state) => {
      const moved = state.moved.map(move => ({ ...move, to: movedTo(move.to, from, to) }))
      return {
        ...state,
        pinned: state.pinned.map(path => movedTo(path, from, to)),
        moved: withMove(await withoutMovesFrom(moved, [from, to, ...notes, ...notes.map(path => movedTo(path, to, from))]), from, to),
      }
    })
    return {}
  }

  /** Agents answer what the user has said about a note before it goes to the trash. Asked for all that are to go, before the first one does. */
  async #mayGo(places: readonly Place[], by: NoteAgent | undefined): Promise<void> {
    if (by === undefined) return
    for (const { path } of places) {
      if (await this.#margins.isAwaited(path)) throw new Refusal(409, 'UNANSWERED', `comments of the user on "${path}" wait for an answer`)
    }
  }

  /** @returns how many notes there were, and where one of them is now. */
  async #deleteFolder(dir: string, by: NoteAgent | undefined): Promise<{ trashed: number; path?: string }> {
    const places = (await entriesBelow(dir)).flatMap(entry => entry.isDirectory() ? [] : placeIn(this.#mine, join(entry.parentPath, entry.name)) ?? [])
    await this.#mayGo(places, by)
    const paths: string[] = []
    for (const place of places) paths.push(await this.#trash(place))
    // Whatever else the user keeps there is not this plugin's to delete; hidden files are the system's own.
    if ((await entriesBelow(dir)).some(entry => entry.isDirectory() ? isHidden(entry.name) : !entry.name.startsWith('.'))) {
      throw new Refusal(409, 'FOLDER_HAS_FILES', 'the folder also holds files that are not notes, so it was kept')
    }
    await rm(dir, { recursive: true })
    return { trashed: paths.length, ...paths.length === 0 ? {} : { path: paths[0]! } }
  }

  /** Move a note into a folder of the user's library, together with the pictures it shows. */
  async #moveTo(folder: string, place: Place): Promise<string> {
    /** Names of the pictures where the note goes. All folders of the library share one directory for them. */
    const names = new Map<string, string>()
    const bringImages = async (text: string): Promise<void> => {
      for (const name of imagesIn(text)) if (!names.has(name)) {
        const file = await imageFile(place.shelf, name)
        const kept = file === undefined || place.shelf.id === MINE ? file && name : await storeImage(this.#mine, await readFile(file))
        if (kept !== undefined) names.set(name, kept)
      }
    }
    await bringImages(await readNote(place.path))
    const moved = await this.#move(place.path, join(folder, basename(place.path)), async (path, update) => {
      // Its agent may have saved it again while the pictures were copied.
      const text = await readNote(path)
      await bringImages(text)
      const depth = partsBelow(this.root, path)!.length - 1
      const settled = (text: string): string => mapImages(text, (name, written) => names.has(name) ? imageAddress(names.get(name)!, depth) : written)
      await update(async (margin) => {
        if (margin.before === undefined) return margin
        // An agent may have taken some out, and the user may want them back.
        await bringImages(margin.before)
        return { ...margin, before: settled(margin.before), ...margin.after === undefined ? {} : { after: settled(margin.after) } }
      })
      if (settled(text) === text) return
      const { atime, mtime } = await stat(path)
      await replaceFile(path, settled(text))
      // The note is where it was in the list by date: nobody edited it.
      await utimes(path, atime, mtime)
    })
    if (place.shelf.id !== MINE) await dropImages(place.shelf.dir, names.keys())
    return moved
  }

  async #trash({ path, shelf, parts }: Place): Promise<string> {
    // Agents can put a link in the place of a trash, and notes must not leave their shelf through it.
    const dir = await realpath(join(shelf.dir, TRASH_DIR)).catch(ignoreMissing)
    if (dir !== undefined && partsBelow(shelf.dir, dir) === undefined) throw new Refusal(403, 'FORBIDDEN', `"${TRASH_DIR}" leads out of the notes directory`)
    return this.#move(path, await placeAt(join(shelf.dir, TRASH_DIR, ...parts)))
  }

  /**
   * Move a note and its margin, and its pin unless it goes to the trash.
   * @param settle - what else to do about it, before anybody else gets to it.
   */
  #move(from: string, to: string, settle?: (path: string, update: Update) => Promise<void>): Promise<string> {
    return this.#during(this.#margins.move(from, to, () => moveFile(from, to), async (path, update) => {
      const follow = (paths: readonly string[]): string[] => paths.flatMap(item => item !== from ? [item] : path.includes(`${sep}${TRASH_DIR}${sep}`) ? [] : [path])
      await this.#update(async state => ({
        ...state,
        pinned: follow(state.pinned),
        opened: follow(state.opened),
        // There was no note at this path until now, so one that is said to be there is gone for good.
        moved: await withoutMovesFrom(withMove(state.moved.filter(({ to }) => to !== path), from, path), [path]),
      }))
      await settle?.(path, update)
    }))
  }

  /** The note a page or an agent names. Links are followed first, so nothing outside the shelves can be reached. */
  async #place(path: string, by?: NoteAgent): Promise<Place> {
    if (isAbsolute(path)) {
      const real = this.#ctx.fs.processPath(await this.#ctx.fs.resolve(path))
      for (const shelf of await this.shelves()) {
        const place = placeIn(shelf, real)
        if (place === undefined) continue
        if (by !== undefined && by.policy.mode !== 'danger-full-access' && !await staysInWorkspace(shelf)) {
          throw new Refusal(403, 'FORBIDDEN', `"${NOTES_DIR}" leads out of the workspace ${shelf.id}`)
        }
        return place
      }
    }
    throw new Refusal(400, 'NOT_A_NOTE', `"${path}" is not a note`)
  }

  /** A note that is not in the trash. */
  async live(path: string, by?: NoteAgent): Promise<Place> {
    const place = await this.#place(path, by)
    if (place.trashed) throw new Refusal(400, 'IN_TRASH', `"${path}" is in the trash`)
    return place
  }

  async #trashed(path: string, by?: NoteAgent): Promise<Place> {
    const place = await this.#place(path, by)
    if (!place.trashed) throw new Refusal(400, 'NOT_IN_TRASH', `"${path}" is not in the trash`)
    return place
  }

  /** Real path of an existing folder of the user's library. */
  async #folder(folder: string): Promise<string> {
    const names = folder === '' ? [] : folder.split('/')
    const dir = names.every(isFolderName) ? await realpath(join(this.root, ...names)).catch(ignoreMissing) : undefined
    if (dir === undefined || (dir !== this.root && !this.contains(dir))) throw new Refusal(404, 'NO_FOLDER', `no folder "${folder}"`)
    return dir
  }

  async #subfolder(folder: string): Promise<string> {
    const dir = await this.#folder(folder)
    if (dir === this.root) throw new Refusal(400, 'NO_FOLDER', 'name a folder')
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
      const { pinned, roots, opened, moved, form } = JSON.parse(text ?? '{}') as Partial<Record<keyof State | 'form', unknown>>
      return { pinned: strings(pinned), roots: strings(roots), opened: strings(opened), moved: moves(moved, form) }
    } catch {
      return { pinned: [], roots: [], opened: [], moved: [] }
    }
  }

  async #update(next: (state: State) => State | Promise<State>): Promise<void> {
    const write = this.#stateWrites.then(async () => {
      const state = await this.#state()
      const changed = await next(state)
      if (JSON.stringify(changed) === JSON.stringify(state)) return
      await replaceFile(this.#stateFile, JSON.stringify({ ...changed, form: FORM }, null, 2))
    })
    this.#stateWrites = write.catch(() => {})
    await write
  }
}

/** Whether a path is this one, or below it. */
const isAt = (path: string, dir: string): boolean => path === dir || path.startsWith(dir + sep)

/** The path after a note, or a folder it was in, has gone from one place to another. */
const movedTo = (path: string, from: string, to: string): string => isAt(path, from) ? to + path.slice(from.length) : path

/** Paths, and those of the folders they are in. */
function withFolders(paths: readonly string[]): ReadonlySet<string> {
  const all = new Set<string>()
  for (const path of paths) for (let place = path; !all.has(place); place = dirname(place)) all.add(place)
  return all
}

/** Where something is now that was at this path. */
function followed(moved: readonly Moved[], path: string): string {
  const known = moved.filter(({ from }) => isAt(path, from))
  // What is said of the note goes before what is said of its folder.
  const { from, to } = known.reduce((a, b) => b.from.length > a.from.length ? b : a, { from: '', to: '' })
  return from === '' ? path : movedTo(path, from, to)
}

/**
 * Something else is at these places now, or was until now. What was there before is not looked for in the wrong place, nor
 * what was in a folder with the same name: where that went is said of each note from then on.
 */
async function withoutMovesFrom(moved: readonly Moved[], places: readonly string[]): Promise<readonly Moved[]> {
  const taken = withFolders(places)
  const over = moved.filter(({ from }) => taken.has(from))
  if (over.length === 0) return moved
  const kept = moved.filter(({ from }) => !taken.has(from))
  const known = new Set([...places, ...kept.map(({ from }) => from)])
  const single = await Promise.all(over.map(async ({ from, to }) => (await notesBelow(to)).map(path => ({ from: movedTo(path, to, from), to: path }))))
  // When there are too many, these go first.
  return [...single.flat().filter(({ from }) => !known.has(from)), ...kept].slice(-MOST_MOVED)
}

/** Something went from one place to another, and with it all that had come there from elsewhere. */
function withMove(moved: readonly Moved[], from: string, to: string): readonly Moved[] {
  // What is said of a folder it came with does not go for it any more.
  const before = moved.filter(({ to: folder }) => from.startsWith(folder + sep)).map(move => movedTo(from, move.to, move.from)).filter(path => followed(moved, path) === from)
  const gone = new Set([...before, from])
  const others = moved.map(move => ({ from: move.from, to: movedTo(move.to, from, to) })).filter(move => !gone.has(move.from) && move.from !== move.to)
  return [...others, ...[...gone].map(path => ({ from: path, to }))].slice(-MOST_MOVED)
}

/** Keep what a note would say without the agents' changes, unless that is what it says. */
function withBefore(margin: KeptMargin, before: string, after: string): KeptMargin {
  return before === after ? withoutBefore(margin) : { ...margin, before, after }
}

function withoutBefore({ before: _, after: __, ...margin }: KeptMargin): KeptMargin {
  return margin
}

/** Add to a margin what the user has written with another editor, now that the note says `text`. */
function caughtUp(margin: KeptMargin, text: string): KeptMargin {
  const { before, after } = margin
  return before === undefined || after === undefined || after === text ? margin : withBefore(margin, merge(after, text, before), text)
}

/** A margin for the page, which has the note itself. */
function shown({ after: _, ...margin }: KeptMargin): Margin {
  return margin
}

/** How often a text says something, whatever its lines end with. */
const countOf = (text: string, passage: string): number => text.split(passage.replaceAll('\r\n', '\n')).length - 1

/** dsh writes through hidden directories, which are gone a moment later. */
const isHidden = (name: string): boolean => name.startsWith('.') && !name.endsWith('.tmpdir')

/** All that is in a directory of notes and in its folders, and in the trash. Hidden directories are not looked into. */
async function entriesBelow(dir: string): Promise<Dirent[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const below = await Promise.all(entries.map(async (entry) => {
    if (!entry.isDirectory() || entry.name.startsWith('.') && entry.name !== TRASH_DIR) return []
    // It may have gone meanwhile.
    return await entriesBelow(join(dir, entry.name)).catch(ignoreMissing) ?? []
  }))
  return [...entries, ...below.flat()]
}

/** The notes in a folder of the user's library, and in those in it; none when it is gone. */
async function notesBelow(dir: string): Promise<string[]> {
  const entries = await entriesBelow(dir).catch(() => [])
  return entries.filter(entry => entry.isFile() && entry.name.endsWith('.md') && !entry.name.startsWith('.')).map(({ parentPath, name }) => join(parentPath, name))
}

/** A path in a folder, which is made when it is not there. On some disks the one that is there can have its name in another case. */
async function placeAt(path: string): Promise<string> {
  await mkdir(dirname(path), { recursive: true })
  return join(await realpath(dirname(path)), basename(path))
}

/** Path segments of `path` below `dir`, or undefined when it is not inside. */
function partsBelow(dir: string, path: string): string[] | undefined {
  const below = relative(dir, path)
  const parts = below.split(sep)
  return below === '' || isAbsolute(below) || parts[0] === '..' ? undefined : parts
}

/** Whether the notes of a workspace are inside it. An agent can put a link there, which its sandbox would not follow. */
async function staysInWorkspace({ id, dir }: Shelf): Promise<boolean> {
  return id === MINE || partsBelow(await realpath(id), dir) !== undefined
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

/** Move a file into a folder that is there, without replacing another one, keeping its dates. A taken name gets a number. */
async function moveFile(from: string, to: string): Promise<string> {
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

/** A note's text for what it says about pictures: none when it cannot be read, or not be written back as it was. */
async function readNote(path: string): Promise<string> {
  const data = await readFile(path).catch(() => undefined)
  return data !== undefined && isUtf8(data) ? data.toString('utf8') : ''
}

/**
 * Where a shelf keeps its pictures, or undefined without any. Agents can put a link in its place, and one that leads
 * out of the shelf must not get other files shown, or deleted together with a note.
 */
async function imagesDir(shelf: string): Promise<string | undefined> {
  const dir = await realpath(join(shelf, IMAGES_DIR)).catch(ignoreMissing)
  return dir === undefined || partsBelow(shelf, dir) === undefined ? undefined : dir
}

/** Real path of a picture of this shelf, or undefined when there is none a page may show. */
async function imageFile(shelf: Shelf, name: string): Promise<string | undefined> {
  const file = await realpath(join(shelf.dir, IMAGES_DIR, name)).catch(ignoreMissing)
  if (file === undefined || partsBelow(shelf.dir, file) === undefined) return undefined
  const info = await stat(file)
  return info.isFile() && info.size <= MAX_IMAGE_BYTES ? file : undefined
}

/**
 * Keep a picture in a shelf. It is named by its content, so the same picture is kept once and no other is replaced.
 * @returns its name, or undefined when the data is not a picture.
 */
async function storeImage(shelf: Shelf, data: Buffer): Promise<string | undefined> {
  const type = formatOf(data)
  if (type === undefined) return undefined
  const name = `${createHash('sha256').update(data).digest('hex').slice(0, 16)}.${type}`
  await mkdir(join(shelf.dir, IMAGES_DIR), { recursive: true })
  const dir = await imagesDir(shelf.dir)
  if (dir === undefined) throw new Refusal(403, 'FORBIDDEN', `"${IMAGES_DIR}" leads out of the notes directory`)
  if (await imageFile(shelf, name) === undefined) await replaceFile(join(dir, name), data)
  return name
}

/** File extension for the picture format the data starts with. */
function formatOf(data: Buffer): string | undefined {
  const starts = data.toString('latin1', 0, 12)
  if (starts.startsWith('\x89PNG\r\n\x1a\n')) return 'png'
  if (starts.startsWith('\xff\xd8\xff')) return 'jpg'
  if (/^GIF8[79]a/.test(starts)) return 'gif'
  return /^RIFF[^]{4}WEBP/.test(starts) ? 'webp' : undefined
}

/** Files that may show pictures, whether or not the pages list them as notes, and what a note said before. */
const TEXT_FILE = /\.(?:mdx?|markdown|html?|txt|md\.(?:json|damaged-\d+))$/i

/**
 * Delete pictures of notes that are gone, except those named anywhere else in the shelf, deleted notes included.
 * The notes are gone either way, so a failure only leaves pictures behind.
 * @param shelf - its directory.
 */
async function dropImages(shelf: string, names: Iterable<string>): Promise<void> {
  const unused = new Set(names)
  if (unused.size === 0) return
  // However an address is written, and whether or not the disk tells upper from lower case.
  const plain = (text: string): string => unescaped(text).replace(/(?:%[\da-f]{2})+/gi, decoded).normalize('NFC').toLowerCase()
  try {
    const dir = await imagesDir(shelf)
    if (dir === undefined) return
    for (const entry of await readdir(shelf, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !TEXT_FILE.test(entry.name)) continue
      const data = await readFile(join(entry.parentPath, entry.name))
      // A note that cannot be read may show any of them.
      if (!isUtf8(data)) return
      const text = plain(data.toString('utf8'))
      for (const name of unused) if (text.includes(plain(name))) unused.delete(name)
    }
    await Promise.all([...unused].map(name => unlink(join(dir, name))))
  } catch { /* they stay */ }
}

/** A free variant of a taken name, short enough to stay a valid note name. */
export function numbered(name: string, count: number): string {
  return `${[...name].slice(0, 75).join('')}-${count}`
}

function folderName(given: unknown): string {
  const name = typeof given === 'string' ? given.trim() : given
  if (!isFolderName(name)) throw new Refusal(400, 'BAD_FOLDER_NAME', 'this name cannot be used for a folder')
  return name
}

const folderExists = (): Refusal => new Refusal(409, 'FOLDER_EXISTS', 'a folder with this name already exists')

function refuseExisting(error: NodeJS.ErrnoException): never {
  throw error.code === 'EEXIST' ? folderExists() : error
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter(item => typeof item === 'string') : []
}

function moves(value: unknown, form: unknown): readonly Moved[] {
  const moved = Array.isArray(value) ? value.filter((item): item is Moved => typeof item?.from === 'string' && typeof item.to === 'string') : []
  return form === FORM ? moved : moved.reduce((moved, { from, to }) => withMove(moved, from, to), [] as readonly Moved[])
}
