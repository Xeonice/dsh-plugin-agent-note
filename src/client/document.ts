/**
 * One open note: the text being edited, the version it started from, and an autosave that never
 * overwrites a version it has not seen. No React and no fetch here, so the rules can be tested alone.
 */

/** A note as it is on disk. */
export interface NoteSnapshot {
  readonly text: string
  readonly version: string
}

/** Disk access for one note. */
export interface NoteIo {
  /** @returns the note, or undefined when it does not exist. */
  read(): Promise<NoteSnapshot | undefined>
  /**
   * Save against the version last seen; without one, only create.
   * @returns the new version, or undefined when the disk no longer holds that version.
   */
  write(text: string, version: string | undefined): Promise<string | undefined>
}

export interface NoteState {
  readonly phase: 'loading' | 'ready' | 'missing' | 'failed'
  readonly text: string
  readonly save: 'saved' | 'dirty' | 'saving' | 'failed' | 'conflict'
  /** Why loading or saving failed. */
  readonly error?: string
}

/** The disk holds someone else's change, and only the user can choose between the two texts. */
export class NoteConflictError extends Error {
  constructor() { super('the note changed on disk while it was being edited') }
}

export class NoteDocument {
  #state: NoteState = { phase: 'loading', text: '', save: 'saved' }
  /** What the disk held when this document last agreed with it; undefined once the file is gone. */
  #base: NoteSnapshot | undefined
  /** The other side of a conflict; undefined there means the note was deleted. */
  #theirs: NoteSnapshot | undefined
  #saving: Promise<void> | undefined
  #timer: ReturnType<typeof setTimeout> | undefined
  readonly #listeners = new Set<() => void>()
  readonly #io: NoteIo
  readonly #autosaveMs: number

  constructor(io: NoteIo, autosaveMs = 400) {
    this.#io = io
    this.#autosaveMs = autosaveMs
  }

  readonly getSnapshot = (): NoteState => this.#state

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => { this.#listeners.delete(listener) }
  }

  /** Whether the text on screen has not reached the disk. A file that does not exist is as good as an empty one. */
  get dirty(): boolean {
    return this.#state.phase === 'ready' && this.#state.text !== (this.#base?.text ?? '')
  }

  /** Start a note that has no file yet. Its first text creates one. */
  begin(): void {
    this.#set({ phase: 'ready', text: '', save: 'saved' })
  }

  /** Read the note, replacing whatever this document shows. */
  async load(): Promise<void> {
    try {
      this.#adopt(await this.#io.read())
    } catch (error: unknown) {
      this.#set({ phase: 'failed', text: '', save: 'saved', error: messageOf(error) })
    }
  }

  edit(text: string): void {
    if (this.#state.phase !== 'ready' || text === this.#state.text) return
    const { save } = this.#state
    const isSame = text === (this.#base?.text ?? '')
    this.#set({ phase: 'ready', text, save: save === 'conflict' || save === 'saving' ? save : isSame ? 'saved' : 'dirty' })
    clearTimeout(this.#timer)
    // The state already carries the outcome for the user; there is no caller to tell.
    if (save !== 'conflict' && !isSame) this.#timer = setTimeout(() => { this.flush().catch(() => {}) }, this.#autosaveMs)
  }

  /**
   * Bring the disk up to date with the text on screen.
   * @throws {NoteConflictError} when the user has to resolve a conflict first; or the failure of the save.
   */
  async flush(): Promise<void> {
    for (;;) {
      if (this.#state.save === 'conflict') throw new NoteConflictError()
      if (this.#saving === undefined && !this.dirty) return
      this.#saving ??= this.#save().finally(() => { this.#saving = undefined })
      await this.#saving
    }
  }

  /** The file changed on disk. Unsaved text is left alone: its next save finds the change. */
  async sync(version?: string): Promise<void> {
    await this.#saving?.catch(() => {})
    // Hearing from the Host again is the time to repeat a save that failed.
    if (this.#state.save === 'failed' && this.dirty) return this.flush().catch(() => {})
    if (this.#state.phase === 'loading' || this.dirty) return
    if (version !== undefined && version === this.#base?.version) return
    try {
      const disk = await this.#io.read()
      // The user may have typed, or a save may have landed, while that read was on its way.
      if (!this.dirty && this.#saving === undefined && disk?.version !== this.#base?.version) this.#adopt(disk)
    } catch {
      // The text on screen is still the last one read; the next change notification tries again.
    }
  }

  /** Resolve a conflict in favour of the text on screen. */
  async keepMine(): Promise<void> {
    if (this.#state.save !== 'conflict') return
    this.#base = this.#theirs
    this.#set({ phase: 'ready', text: this.#state.text, save: this.dirty ? 'dirty' : 'saved' })
    await this.flush()
  }

  /** Resolve a conflict in favour of the disk, which may have changed again since. */
  takeTheirs(): void {
    if (this.#state.save !== 'conflict') return
    this.#adopt(this.#theirs)
    void this.sync()
  }

  async #save(): Promise<void> {
    clearTimeout(this.#timer)
    const { text } = this.#state
    this.#set({ phase: 'ready', text, save: 'saving' })
    try {
      const version = await this.#io.write(text, this.#base?.version)
      if (version !== undefined) {
        this.#base = { text, version }
        // Anything typed during the save is still unsaved; the flush loop goes round again for it.
        this.#set({ phase: 'ready', text: this.#state.text, save: this.dirty ? 'dirty' : 'saved' })
        return
      }
      const disk = await this.#io.read()
      // Same text under a new version is not a disagreement: adopt the version, and the flush loop retries.
      if (disk !== undefined && (disk.text === this.#base?.text || disk.text === text)) {
        this.#base = disk
        this.#set({ phase: 'ready', text: this.#state.text, save: this.dirty ? 'dirty' : 'saved' })
        return
      }
      this.#theirs = disk
    } catch (error: unknown) {
      this.#set({ phase: 'ready', text: this.#state.text, save: this.dirty ? 'failed' : 'saved', error: messageOf(error) })
      throw error
    }
    this.#set({ phase: 'ready', text: this.#state.text, save: 'conflict' })
    throw new NoteConflictError()
  }

  #adopt(disk: NoteSnapshot | undefined): void {
    clearTimeout(this.#timer)
    this.#base = disk
    this.#theirs = undefined
    this.#set(disk === undefined
      ? { phase: 'missing', text: '', save: 'saved' }
      : { phase: 'ready', text: disk.text, save: 'saved' })
  }

  #set(state: NoteState): void {
    this.#state = state
    for (const listener of this.#listeners) listener()
  }
}

interface OpenNote { readonly document: NoteDocument; holders: number }

/** Open notes by path, shared by everything that shows them; the review panel must save before it answers. */
export class NoteDocuments {
  readonly #open = new Map<string, OpenNote>()
  readonly #ioFor: (path: string) => NoteIo

  constructor(ioFor: (path: string) => NoteIo) { this.#ioFor = ioFor }

  /** Start a new note at a path nothing uses yet. It gets a file once it has text. */
  begin(path: string): void {
    this.#entry(path).document.begin()
  }

  /** Get the note's one document, reading it on first use. Pair with {@link release}. */
  retain(path: string): NoteDocument {
    const known = this.#open.get(path)
    const entry = known ?? this.#entry(path)
    if (known === undefined) void entry.document.load()
    entry.holders += 1
    return entry.document
  }

  /** Let go of a note. Text that cannot be saved stays here, so reopening the note shows it again. */
  release(path: string): void {
    const entry = this.#open.get(path)
    if (entry === undefined) return
    entry.holders -= 1
    void entry.document.flush().catch(() => {}).then(() => { this.#dropIdle(path, entry) })
  }

  /** Save one note if it is open. */
  async flush(path: string): Promise<void> {
    await this.#open.get(path)?.document.flush()
  }

  /** Save every open note, for a page that is going away. */
  flushAll(): void {
    for (const { document } of this.#open.values()) document.flush().catch(() => {})
  }

  /** Look at the disk again for every open note. */
  syncAll(): void {
    for (const [path, entry] of this.#open) void entry.document.sync().then(() => { this.#dropIdle(path, entry) })
  }

  #dropIdle(path: string, entry: OpenNote): void {
    if (entry.holders === 0 && !entry.document.dirty && this.#open.get(path) === entry) this.#open.delete(path)
  }

  #entry(path: string): OpenNote {
    const entry = { document: new NoteDocument(this.#ioFor(path)), holders: 0 }
    this.#open.set(path, entry)
    return entry
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
