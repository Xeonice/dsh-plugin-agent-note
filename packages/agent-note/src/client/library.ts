/** The notes as the page knows them: the list as the Host last reported it, and what a path alone says. */
import { Store } from '../../../md-comments/src/shared-with-plugins/client/store.ts'
import { noteNameOf, type NoteChange, type NoteList, type NoteRow } from '../both/contract.ts'
import type { NoteApi } from './api.ts'

const SEARCH_DELAY_MS = 150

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

export const isInTrash = (path: string): boolean => /[\\/]\.trash[\\/]/.test(path)

/** Name of the note that agents keep at a path. */
export const nameOf = (path: string): string | undefined => noteNameOf(path.replaceAll('\\', '/'))

/** Whether a note is one that agents keep in a workspace, and not in the user's own library. */
export const isKeptByAgents = (path: string): boolean => nameOf(path) !== undefined

/** Root of the workspace whose agents keep the note; undefined for the user's own. */
export function rootOf(path: string): string | undefined {
  return /^(.*)[\\/]\.dsh[\\/]notes[\\/][^\\/]+$/.exec(path)?.[1]
}
