/** What the notes page shows: the list as the Host last reported it, and what the user selected in it. */
import { MINE, type NoteChange, type NoteList, type NoteRow } from '../shared.ts'
import type { NoteApi } from './io.ts'
import { isKeptByAgents } from './note-call.ts'
import type { Side } from './SidePane.tsx'

const SEARCH_DELAY_MS = 150

/** A value components can subscribe to. */
export class Store<T> {
  #value: T
  readonly #listeners = new Set<() => void>()

  constructor(value: T) { this.#value = value }

  readonly getSnapshot = (): T => this.#value

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => { this.#listeners.delete(listener) }
  }

  protected set(value: T): void {
    this.#value = value
    for (const listener of [...this.#listeners]) listener()
  }
}

export interface LibraryState {
  /** Undefined until the first answer. */
  readonly list?: NoteList
  readonly query: string
  /** Notes that match the query; undefined without one, and until its first answer. */
  readonly found?: readonly NoteRow[]
  /** Why the last read failed. */
  readonly error?: string
}

export class Library extends Store<LibraryState> {
  readonly #api: Pick<NoteApi, 'list' | 'change'>
  #reading: Promise<void> = Promise.resolve()
  #queued: Promise<void> | undefined
  #timer: ReturnType<typeof setTimeout> | undefined

  constructor(api: Pick<NoteApi, 'list' | 'change'>) {
    super({ query: '' })
    this.#api = api
  }

  /** Read the list. A read that is already running may miss what just changed, so this one starts after it. */
  readonly refresh = (): Promise<void> => this.#queued ??= this.#reading.then(() => {
    this.#queued = undefined
    return this.#reading = this.#read()
  })

  search(query: string): void {
    if (query === this.getSnapshot().query) return
    clearTimeout(this.#timer)
    const { found, ...state } = this.getSnapshot()
    // The previous results stay until the new ones arrive, so the list does not flash.
    this.set({ ...state, query, ...query.trim() === '' || found === undefined ? {} : { found } })
    if (query.trim() !== '') this.#timer = setTimeout(() => { void this.refresh() }, SEARCH_DELAY_MS)
  }

  /** @returns as soon as it is done; the list follows. */
  async change(change: NoteChange): Promise<{ readonly path?: string }> {
    try {
      return await this.#api.change(change)
    } finally {
      void this.refresh()
    }
  }

  async #read(): Promise<void> {
    const { query } = this.getSnapshot()
    try {
      const [list, found] = await Promise.all([this.#api.list(''), query.trim() === '' ? undefined : this.#api.list(query)])
      const now = this.getSnapshot()
      this.set({ list, query: now.query, ...query !== now.query ? now.found && { found: now.found } : found && { found: found.notes } })
    } catch (error: unknown) {
      this.set({ ...this.getSnapshot(), error: error instanceof Error ? error.message : String(error) })
    }
  }
}

/** A list of notes: all of the user's, one folder (`mine/<folder>`), all agents', one workspace (its root), or the trash. */
export type View = string

export const AGENTS: View = 'agents'
export const TRASH: View = 'trash'
export const folderView = (folder: string): View => folder === '' ? MINE : `${MINE}/${folder}`

/** Folder a new note goes to from a view. */
export const folderOf = (view: View): string => view.startsWith(`${MINE}/`) ? view.slice(MINE.length + 1) : ''

export const isMine = (view: View): boolean => view === MINE || view.startsWith(`${MINE}/`)

export function inView(row: Pick<NoteRow, 'shelf' | 'folder' | 'deletedAt'>, view: View): boolean {
  if (row.deletedAt !== undefined || view === TRASH) return row.deletedAt !== undefined && view === TRASH
  return view === row.shelf || (row.shelf === MINE ? view === folderView(row.folder) : view === AGENTS)
}

export const isInTrash = (path: string): boolean => /[\\/]\.trash[\\/]/.test(path)

/** Where to open a note: in the view that is open if that has it, and else in the one that does. Notes that are new may not be on the list yet. */
export function viewFor(path: string, view: View, list: NoteList | undefined): View {
  const row = list?.notes.find(row => row.path === path)
  if (row !== undefined && inView(row, view)) return view
  if (row === undefined ? isInTrash(path) : row.deletedAt !== undefined) return TRASH
  return (row === undefined ? isKeptByAgents(path) : row.shelf !== MINE) ? AGENTS : MINE
}

export interface Selection {
  readonly view: View
  readonly path?: string | undefined
  /** Whether the user came here for this note, and it has not been found yet. Nothing else is shown in its place then. */
  readonly isAsked?: boolean | undefined
  /** Which half a page too narrow for both of them shows. */
  readonly step: 'list' | 'note'
  /** Whether a page with room for both shows only the note. */
  readonly listHidden?: boolean
  /** Whether the title stands for the folders above the notes. */
  readonly foldersHidden?: boolean
  /** What is shown beside the note, whichever it is. */
  readonly side?: Side | undefined
  /** Where the user left their own notes for another list. */
  readonly left?: Pick<Selection, 'view' | 'path'>
}

/** The page has no address of its own, so what it shows is kept for this browser tab, and how it looks for good. */
export class SelectionStore extends Store<Selection> {
  static readonly #KEY = 'agent-notes.selection'
  static readonly #FOLDERS_KEY = 'agent-notes.folders'

  constructor() {
    super({ view: MINE, step: 'list', ...read(SelectionStore.#KEY), foldersHidden: localStorage.getItem(SelectionStore.#FOLDERS_KEY) === 'hidden' })
  }

  readonly select = (change: Partial<Selection>): void => {
    const { isAsked, ...now } = this.getSnapshot()
    const { view, path } = now
    const leaves = isMine(view) && change.view !== undefined && !isMine(change.view)
    this.set({ ...now, ...isAsked === true && !('path' in change) && { isAsked }, ...leaves && { left: { view, path } }, ...change })
    sessionStorage.setItem(SelectionStore.#KEY, JSON.stringify(this.getSnapshot()))
    if (change.foldersHidden !== undefined) localStorage.setItem(SelectionStore.#FOLDERS_KEY, change.foldersHidden ? 'hidden' : 'shown')
  }
}

function read(key: string): Partial<Selection> {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? '{}') as Partial<Selection>
  } catch {
    return {}
  }
}

export interface NoteGroup {
  readonly label: string
  readonly rows: readonly NoteRow[]
}

/** Newest first, under the headings people know from their notes app; pinned notes come before all of them. */
export function groupByDate(rows: readonly NoteRow[], now: Date, locale: string, label: (key: 'pinned' | 'today' | 'yesterday' | 'week' | 'month') => string): NoteGroup[] {
  const midnight = (days: number): number => new Date(now.getFullYear(), now.getMonth(), now.getDate() - days).getTime()
  const headingOf = (row: NoteRow): string => {
    if (row.pinned) return label('pinned')
    const date = dateOf(row)
    if (date >= midnight(0)) return label('today')
    if (date >= midnight(1)) return label('yesterday')
    if (date >= midnight(7)) return label('week')
    if (date >= midnight(30)) return label('month')
    const sameYear = new Date(date).getFullYear() === now.getFullYear()
    return new Intl.DateTimeFormat(locale, sameYear ? { month: 'long' } : { year: 'numeric', month: 'long' }).format(date)
  }
  const sorted = [...rows].sort((a, b) => Number(b.pinned) - Number(a.pinned) || dateOf(b) - dateOf(a))
  const groups = new Map<string, NoteRow[]>()
  for (const row of sorted) {
    const heading = headingOf(row)
    const group = groups.get(heading)
    if (group === undefined) groups.set(heading, [row])
    else group.push(row)
  }
  return [...groups].map(([label, rows]) => ({ label, rows }))
}

/** The date a list goes by: when a note was deleted, or last changed. */
export const dateOf = (row: NoteRow): number => row.deletedAt ?? row.updatedAt

/** As much of a date as it takes: the time today, the weekday within a week, the year only of another one. */
export function shortDate(date: number, now: Date, locale: string): string {
  const day = new Date(date)
  const weekAgo = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6)
  const parts: Intl.DateTimeFormatOptions = day.toDateString() === now.toDateString() ? { hour: '2-digit', minute: '2-digit' }
    : day >= weekAgo && day < now ? { weekday: 'short' }
    : day.getFullYear() === now.getFullYear() ? { month: 'short', day: 'numeric' }
    : { year: 'numeric', month: 'numeric', day: 'numeric' }
  return new Intl.DateTimeFormat(locale, parts).format(day)
}
