/** What the user has begun beside notes, by note. Pages come and go while it is not finished, and notes go elsewhere. */
import type { Anchor } from 'dsh-plugin-md-editor/client'
import type { NoteList, NoteRow } from '../shared.ts'
import { Store } from './library.ts'
import type { Picture } from './picture.ts'

/** The comment the user is about to make: on a passage, or on the whole note. */
export interface Draft { readonly passage?: Anchor }

export const drafts = new Map<string, Draft>()

/** @returns what this browser tab still has after a reload. */
function recall<T>(key: string): readonly [string, T][] {
  try {
    return 'sessionStorage' in globalThis ? [...JSON.parse(sessionStorage.getItem(key) ?? '[]') as [string, T][]] : []
  } catch {
    // Whatever is there was not written by this.
    return []
  }
}

function remember(key: string, kept: ReadonlyMap<string, unknown>): void {
  // Without room for it, it is still there until the page is reloaded.
  try { sessionStorage.setItem(key, JSON.stringify([...kept])) } catch {}
}

class Kept extends Map<string, string> {
  static readonly #KEY = 'agent-notes.begun'

  constructor() {
    super()
    for (const [name, text] of recall<string>(Kept.#KEY)) super.set(name, text)
  }

  override set(name: string, text: string): this {
    super.set(name, text)
    remember(Kept.#KEY, this)
    return this
  }

  override delete(name: string): boolean {
    const had = super.delete(name)
    if (had) remember(Kept.#KEY, this)
    return had
  }
}

/** What is in the fields. Their names start with the path of the note, and that of the message box is the path itself. */
export const begun: Map<string, string> = new Kept()

/** A passage the user asks about. */
export interface Quote {
  readonly id: string
  readonly passage: Anchor
}

/** What goes with the next message about a note, besides its text. */
export interface Enclosed {
  readonly quotes: readonly Quote[]
  readonly pictures: readonly Picture[]
  /** Comments the user does not want to go with it. Those that are made later do. */
  readonly without: readonly string[]
}

const NOTHING: Enclosed = { quotes: [], pictures: [], without: [] }

/** Something there is one of for each note at most, by path. */
export class ByNote<T> extends Store<ReadonlyMap<string, T>> {
  readonly #key: string | undefined

  /** @param key - set to have it after a reload as well. */
  constructor(key?: string) {
    super(new Map(key === undefined ? [] : recall<T>(key)))
    this.#key = key
  }

  protected override set(value: ReadonlyMap<string, T>): void {
    if (this.#key !== undefined) remember(this.#key, value)
    super.set(value)
  }

  of(path: string): T | undefined { return this.getSnapshot().get(path) }

  /** @param value - undefined when there is none any more. */
  put(path: string, value: T | undefined): void {
    if (this.of(path) === value) return
    const next = new Map(this.getSnapshot())
    if (value === undefined) next.delete(path)
    else next.set(path, value)
    this.set(next)
  }

  /** The note, or all in a folder, is elsewhere now. */
  move(from: string, to: string): void {
    const next = new Map(this.getSnapshot())
    if (moveKeys(next, from, to)) this.set(next)
  }
}

class Enclosures extends ByNote<Enclosed> {
  override of(path: string): Enclosed { return super.of(path) ?? NOTHING }

  change(path: string, change: Partial<Enclosed>): void { this.put(path, { ...this.of(path), ...change }) }

  /** Take out what a message had with it. What has been added since then goes with the next one. */
  sent(path: string, { quotes, pictures }: Pick<Enclosed, 'quotes' | 'pictures'>): void {
    const now = this.of(path)
    const isLeft = (sent: readonly { readonly id: string }[]) => ({ id }: { readonly id: string }): boolean => !sent.some(one => one.id === id)
    const left = { quotes: now.quotes.filter(isLeft(quotes)), pictures: now.pictures.filter(isLeft(pictures)), without: [] }
    this.put(path, left.quotes.length + left.pictures.length === 0 ? undefined : left)
  }
}

export const enclosed = new Enclosures()

class NewNotes extends ByNote<NoteRow> {
  override move(from: string, to: string): void {
    for (const row of [...this.getSnapshot().values()]) {
      const path = movedTo(row.path, from, to)
      if (path === row.path) continue
      this.put(row.path, undefined)
      this.put(path, { ...row, path, folder: folderAt(path, row) })
    }
  }
}

/** The folder of a new note that is at another path of the library now. */
function folderAt(path: string, { path: before, folder }: NoteRow): string {
  const [was, is] = [before, path].map(path => path.split(/[\\/]/))
  const depth = folder === '' ? 0 : folder.split('/').length
  return is!.slice(was!.length - 1 - depth, -1).join('/')
}

/** New notes without text. They have no file, so the Host does not list them. */
export const unwritten = new NewNotes('agent-notes.new')

let quotes = 0
/** A passage under a name that no comment has. */
export function quoteOf(passage: Anchor): Quote {
  quotes += 1
  return { id: `quote-${quotes}`, passage }
}

/** @param unchanged - what the field says when nobody has written in it. */
export function keep(name: string, text: string, unchanged = ''): void {
  if (text === unchanged) begun.delete(name)
  else begun.set(name, text)
}

/** Name of the field for a comment, for something else about it, or for a new one. */
export const fieldOf = (path: string, id: string, kind = 'add'): string => [path, id, kind].join('\0')

/** Whether a path, or a name that starts with one, is that of a note, or of something in a folder. */
export const isOf = (name: string, path: string): boolean => name === path || name.startsWith(path) && /[\0/\\]/.test(name[path.length]!)

/** The path of a note, or a name that starts with it, after the note or a folder it was in has gone from one place to another. */
export function movedTo(name: string, from: string, to: string): string {
  return isOf(name, from) ? to + name.slice(from.length) : name
}

/**
 * Take along what is kept for a note, or for all in a folder, that is elsewhere now.
 * @returns whether there was any.
 */
export function moveKeys<T>(kept: Map<string, T>, from: string, to: string): boolean {
  const names = from === to ? [] : [...kept.keys()].filter(name => isOf(name, from))
  for (const name of names) {
    const value = kept.get(name)!
    kept.delete(name)
    kept.set(movedTo(name, from, to), value)
  }
  return names.length > 0
}

/** Whether there is something beside a note that the user would miss. */
export function isBegun(path: string): boolean {
  const { quotes, pictures } = enclosed.of(path)
  return quotes.length + pictures.length > 0 || [...begun.keys()].some(name => isOf(name, path))
}

/** Take along all that is begun beside a note, or beside those in a folder, that is elsewhere now. */
export function moveBegun(from: string, to: string): void {
  moveKeys(begun, from, to)
  moveKeys(drafts, from, to)
  enclosed.move(from, to)
  unwritten.move(from, to)
}

/** Forget what is begun beside a note that is gone for good. */
export function dropBegun(path: string): void {
  for (const kept of [begun, drafts]) for (const name of [...kept.keys()]) if (isOf(name, path)) kept.delete(name)
  enclosed.put(path, undefined)
  unwritten.put(path, undefined)
}

/** The moves that took something from where there is no note any more, the first one first. */
export const movesIn = ({ moved, notes }: Pick<NoteList, 'moved' | 'notes'>): NoteList['moved'] =>
  moved.filter(({ from }) => !notes.some(({ path }) => isOf(path, from)))
