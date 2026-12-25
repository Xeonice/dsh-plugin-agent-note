/**
 * One open file: the text being edited, the version it started from, and an autosave that never
 * overwrites a version it has not seen. No React and no fetch here, so the rules can be tested alone.
 */
import { ApiError } from '../api.ts'

/** A file as it is on disk. */
export interface DocumentSnapshot {
  readonly text: string
  readonly version: string
  /** Set when the Host takes no changes to it. */
  readonly readOnly?: boolean
}

/** Disk access for one file. */
export interface DocumentIo {
  /** @returns the file, or undefined when it does not exist. */
  read(): Promise<DocumentSnapshot | undefined>
  /**
   * Save against the version last seen; without one, only create.
   * @returns the new version, or undefined when the disk no longer holds that version.
   */
  write(text: string, version: string | undefined): Promise<string | undefined>
  /**
   * Bring what is typed along to what the file says now, where the Host has changed it by itself and in nothing the user
   * has a say in. Not set for a Host that never does.
   * @param before - what the file said when that was typed.
   * @returns undefined when somebody else has changed it as well.
   */
  rebase?(typed: string, before: string, now: string): string | undefined
  /** Whether a save gets there also when the page is gone right after sending it. Not set where nobody can say. */
  outlasts?(text: string, version: string | undefined): boolean
}

/** What was typed into a file and is not on disk, for the next page to go on with. */
export interface Unsaved {
  readonly text: string
  /** What the disk held when that was typed. Not set for a file that did not exist. */
  readonly base?: DocumentSnapshot
}

export interface DocumentState {
  readonly phase: 'loading' | 'ready' | 'missing' | 'failed'
  readonly text: string
  readonly save: 'saved' | 'dirty' | 'saving' | 'failed' | 'conflict'
  /** Why loading or saving failed. */
  readonly cause?: unknown
  /** Why the disk could not be looked at again. The text is the last that could be read, and may be out of date. */
  readonly stale?: unknown
}

/** The disk holds someone else's change, and only the user can choose between the two texts. */
export class ConflictError extends Error {
  constructor() { super('the file changed on disk while it was being edited') }
}

let count = 0

export class OpenDocument {
  /** Tells it from the others, also after its file has gone somewhere else. */
  readonly id = count += 1
  #state: DocumentState = { phase: 'loading', text: '', save: 'saved' }
  /** What the disk held when this document last agreed with it; undefined once the file is gone. */
  #base: DocumentSnapshot | undefined
  /** The conflict the user has to resolve. No `theirs` in it means the file was deleted. */
  #conflict: { readonly theirs: DocumentSnapshot | undefined } | undefined
  /** Goes up with everything heard from the disk. What was asked before that may be older. */
  #answers = 0
  #arrivals = 0
  #saving: Promise<void> | undefined
  #timer: ReturnType<typeof setTimeout> | undefined
  readonly #listeners = new Set<() => void>()
  #io: DocumentIo
  readonly #autosaveMs: number
  readonly #retryMs: number

  constructor(io: DocumentIo, autosaveMs = 400, retryMs = 5000) {
    this.#io = io
    this.#autosaveMs = autosaveMs
    this.#retryMs = retryMs
  }

  readonly getSnapshot = (): DocumentState => this.#state

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => { this.#listeners.delete(listener) }
  }

  /** Whether the text on screen has not reached the disk. A file that does not exist is as good as an empty one. */
  get dirty(): boolean {
    return this.#state.phase === 'ready' && this.#state.text !== (this.#base?.text ?? '')
  }

  /** The version on disk that this document last agreed with. */
  get version(): string | undefined { return this.#base?.version }

  /** Goes up whenever the disk turns out to hold what someone else wrote since the file was opened. */
  get arrivals(): number { return this.#arrivals }

  get readOnly(): boolean { return this.#base?.readOnly === true }

  /** What would be lost if the page went away now, with only a last {@link flush}. */
  get unsaved(): Unsaved | undefined {
    if (!this.dirty) return undefined
    const { text, save } = this.#state
    // The last flush sends it at once only when nothing else is in its way.
    if (save === 'dirty' && this.#io.outlasts?.(text, this.#base?.version)) return undefined
    return { text, ...this.#base && { base: this.#base } }
  }

  /** Start a text that has no file yet. Its first words create one. */
  begin(): void {
    this.#set({ phase: 'ready', text: '', save: 'saved' })
  }

  /** Start with what an earlier page could not save, instead of reading the file. Saving it finds out what the disk holds by now. */
  async resume({ text, base }: Unsaved): Promise<void> {
    this.#base = base
    this.#settle(text)
    // The state already carries the outcome for the user.
    await this.flush().catch(() => {})
  }

  /** Read the file for the first time. */
  async load(): Promise<void> {
    const io = this.#io
    try {
      const disk = await io.read()
      if (this.#io !== io) return this.load()
      this.#adopt(disk)
    } catch (error: unknown) {
      this.#set({ phase: 'failed', text: '', save: 'saved', cause: error })
    }
  }

  edit(text: string): void {
    if (this.#state.phase !== 'ready' || text === this.#state.text) return
    const { save, stale } = this.#state
    const isSame = text === (this.#base?.text ?? '')
    this.#set({ phase: 'ready', text, save: save === 'conflict' || save === 'saving' ? save : isSame ? 'saved' : 'dirty', stale })
    clearTimeout(this.#timer)
    // The state already carries the outcome for the user; there is no caller to tell.
    if (save === 'conflict') return
    if (!isSame) this.#timer = setTimeout(() => { this.flush().catch(() => {}) }, this.#autosaveMs)
    // Changes on disk were left for the next save to find, and now there is none to come.
    else void this.sync()
  }

  /**
   * Bring the disk up to date with the text on screen.
   * @throws {ConflictError} when the user has to resolve a conflict first; or the failure of the save.
   */
  async flush(): Promise<void> {
    for (;;) {
      if (this.#state.save === 'conflict') throw new ConflictError()
      if (this.#saving === undefined && !this.dirty) return
      this.#saving ??= this.#save().finally(() => { this.#saving = undefined })
      await this.#saving
    }
  }

  /**
   * Look at the disk again. Unsaved text is left alone: its next save finds what has changed.
   * @param version - what the disk is said to hold, when known.
   */
  async sync(version?: string): Promise<void> {
    await this.#saving?.catch(() => {})
    // Hearing from the Host again is the time to repeat a save that failed.
    if (this.#state.save === 'failed' && this.dirty) return this.flush().catch(() => {})
    if (this.#state.phase === 'loading' || this.dirty) return
    if (version !== undefined && version === this.#base?.version && this.#state.phase === 'ready' && this.#state.stale === undefined) {
      this.#answers += 1
      return
    }
    for (;;) {
      const answers = this.#answers
      try {
        const disk = await this.#io.read()
        // The user has typed while that read was on its way. The next save finds the change.
        if (this.dirty || this.#saving !== undefined) return
        // A save or another look has come back meanwhile, and what was read may be older than that.
        if (this.#answers !== answers) continue
        if (disk?.version !== this.#base?.version || this.#state.phase === 'failed') this.#adopt(disk)
        else {
          this.#answers += 1
          if (this.#state.stale !== undefined) this.#set({ ...this.#state, stale: undefined })
        }
      } catch (error: unknown) {
        // What has come back meanwhile knows better.
        if (this.#answers === answers) this.#set(this.#state.phase === 'ready' ? { ...this.#state, stale: error } : { phase: 'failed', text: '', save: 'saved', cause: error })
      }
      return
    }
  }

  /** The file is somewhere else now. This goes on there, with what is typed and not saved yet. */
  async move(io: DocumentIo): Promise<void> {
    this.#io = io
    // Whatever is still said about the old place is out of date.
    this.#answers += 1
    // That the file was gone from there is no reason to ask the user anything.
    if (this.#conflict !== undefined && this.#conflict.theirs === undefined) {
      this.#conflict = undefined
      this.#settle()
    }
    // The state already carries the outcome for the user.
    await (this.dirty ? this.flush().catch(() => {}) : this.sync())
  }

  /** Resolve a conflict in favour of the text on screen, over whatever the disk holds by now. */
  async keepMine(): Promise<void> {
    const conflict = this.#conflict
    if (conflict === undefined) return
    // An agent may have written again since. Without a look, this save would only run into that.
    const io = this.#io
    const theirs = await io.read().catch(() => conflict.theirs)
    // Resolved while that read was on its way, by a second click or the other button. There may even be a new conflict,
    // which the user has not decided about.
    if (this.#conflict !== conflict) return
    // It has moved meanwhile, and what was read is from where it was.
    if (this.#io !== io) return this.keepMine()
    this.#answers += 1
    this.#conflict = undefined
    this.#base = theirs
    // It may have moved since the conflict, too, and then the Host has changed something in it.
    this.#settle(conflict.theirs && theirs && io.rebase?.(this.#state.text, conflict.theirs.text, theirs.text))
    await this.flush()
  }

  /** Resolve a conflict in favour of the disk, which may have changed again since. */
  takeTheirs(): void {
    if (this.#conflict === undefined) return
    this.#adopt(this.#conflict.theirs)
    void this.sync()
  }

  async #save(): Promise<void> {
    clearTimeout(this.#timer)
    const { text, stale } = this.#state
    const io = this.#io
    this.#set({ phase: 'ready', text, save: 'saving', stale })
    try {
      const version = await io.write(text, this.#base?.version)
      if (version !== undefined) {
        this.#agree({ text, version })
        return
      }
      this.#arrivals += 1
      const disk = await io.read().catch((error: unknown) => {
        // Known to be out of date from here on, also once the user takes back what was typed.
        this.#set({ ...this.#state, stale: error })
        throw error
      })
      // It has moved meanwhile. The flush loop goes round again, to where it is.
      if (this.#io !== io) {
        this.#settle()
        return
      }
      if (disk !== undefined) {
        const typed = this.#state.text
        // Same text under a new version is not a disagreement: adopt the version, and the flush loop retries.
        const next = disk.text === this.#base?.text || disk.text === text ? typed : this.#base && io.rebase?.(typed, this.#base.text, disk.text)
        if (next !== undefined) {
          this.#agree(disk, next)
          return
        }
      }
      this.#conflict = { theirs: disk }
    } catch (error: unknown) {
      this.#set({ phase: 'ready', text: this.#state.text, save: this.dirty ? 'failed' : 'saved', cause: error, stale: this.#state.stale })
      // Nobody answered. The text should get there once somebody does, also when nobody looks. A refusal would only come again.
      const isRefused = error instanceof ApiError && error.code !== ''
      if (this.dirty && !isRefused) this.#timer = setTimeout(() => { this.flush().catch(() => {}) }, this.#retryMs)
      throw error
    }
    this.#set({ phase: 'ready', text: this.#state.text, save: 'conflict' })
    throw new ConflictError()
  }

  /** The disk holds this now. Anything typed since is still unsaved; the flush loop goes round again for it. */
  #agree(disk: DocumentSnapshot, text = this.#state.text): void {
    this.#answers += 1
    this.#base = disk
    this.#settle(text)
  }

  /** Neither saving nor in a conflict. */
  #settle(text = this.#state.text): void {
    this.#state = { ...this.#state, text }
    this.#set({ phase: 'ready', text, save: this.dirty ? 'dirty' : 'saved' })
  }

  /** Show what the disk holds instead of the text on screen. */
  #adopt(disk: DocumentSnapshot | undefined): void {
    clearTimeout(this.#timer)
    this.#answers += 1
    if (this.#state.phase !== 'loading') this.#arrivals += 1
    this.#base = disk
    this.#conflict = undefined
    this.#set(disk === undefined
      ? { phase: 'missing', text: '', save: 'saved' }
      : { phase: 'ready', text: disk.text, save: 'saved' })
  }

  #set(state: DocumentState): void {
    this.#state = state
    for (const listener of this.#listeners) listener()
  }
}

interface Entry { readonly document: OpenDocument; holders: number }

/** Open files by path, shared by everything that shows them. */
export class OpenDocuments {
  readonly #open = new Map<string, Entry>()
  readonly #ioFor: (path: string) => DocumentIo

  constructor(ioFor: (path: string) => DocumentIo) { this.#ioFor = ioFor }

  /** Start a text at a path nothing uses yet. It gets a file once it has words. */
  begin(path: string): void {
    this.#entry(path).document.begin()
  }

  /** Go on with what an earlier page could not save. Once that is on disk, the file is open only where something shows it. */
  resume(path: string, unsaved: Unsaved): void {
    // What is open already is ahead of that.
    if (this.#open.has(path)) return
    const entry = this.#entry(path)
    void entry.document.resume(unsaved).then(() => { this.#dropIdle(entry) })
  }

  /** Get the file's one document, reading it on first use. Pair with {@link release}. */
  retain(path: string): OpenDocument {
    const known = this.#open.get(path)
    const entry = known ?? this.#entry(path)
    if (known === undefined) void entry.document.load()
    entry.holders += 1
    return entry.document
  }

  /** Let go of a document, wherever its file is by now. Text that cannot be saved stays here, so reopening the file shows it again. */
  release(document: OpenDocument): void {
    const entry = [...this.#open.values()].find(entry => entry.document === document)
    if (entry === undefined) return
    entry.holders -= 1
    void document.flush().catch(() => {}).then(() => { this.#dropIdle(entry) })
  }

  /** The document of a file that is open. */
  at(path: string): OpenDocument | undefined { return this.#open.get(path)?.document }

  /** Where the file of a document is, as long as that is open. */
  pathOf(document: OpenDocument): string | undefined {
    return [...this.#open].find(([, entry]) => entry.document === document)?.[0]
  }

  /**
   * Files are somewhere else now. Those that are open go on there, with what is typed and not saved yet.
   * @param placeOf - where a file is that was at a path.
   */
  move(placeOf: (path: string) => string): void {
    for (const [path, entry] of [...this.#open]) {
      const to = placeOf(path)
      // One that was opened there already shows the same file.
      if (to === path || this.#open.has(to)) continue
      this.#open.delete(path)
      this.#open.set(to, entry)
      void entry.document.move(this.#ioFor(to)).then(() => { this.#dropIdle(entry) })
    }
  }

  /** Save one file if it is open. */
  async flush(path: string): Promise<void> {
    await this.#open.get(path)?.document.flush()
  }

  /** Save every open file, for a page that is going away. */
  flushAll(): void {
    for (const { document } of this.#open.values()) document.flush().catch(() => {})
  }

  /** By path, what would be lost if the page went away now, with only {@link flushAll}. */
  unsaved(): [string, Unsaved][] {
    return [...this.#open].flatMap(([path, { document }]) => document.unsaved === undefined ? [] : [[path, document.unsaved]])
  }

  /** Look at the disk again for every open file. */
  syncAll(): void {
    for (const entry of this.#open.values()) void entry.document.sync().then(() => { this.#dropIdle(entry) })
  }

  #dropIdle(entry: Entry): void {
    if (entry.holders > 0 || entry.document.dirty) return
    for (const [path, open] of this.#open) if (open === entry) this.#open.delete(path)
  }

  #entry(path: string): Entry {
    const entry = { document: new OpenDocument(this.#ioFor(path)), holders: 0 }
    this.#open.set(path, entry)
    return entry
  }
}
