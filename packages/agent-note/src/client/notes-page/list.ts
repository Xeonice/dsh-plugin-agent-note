/** What the notes page lists: which notes, in which order and under which headings, and what the user selected. */
import { Store } from '../../../../md-comments/src/shared-with-plugins/client/store.ts'
import { MINE, type NoteList, type NoteRow } from '../../both/contract.ts'
import { isInTrash, isKeptByAgents } from '../library.ts'
import type { Side } from '../open-note/SidePane.tsx'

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
