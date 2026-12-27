/**
 * What agents have changed in the notes that are open, told to the Host when one of them is saved. The Host could only guess from the text
 * what the user has written or taken back right beside a change; the editor has seen it.
 */
import type { DocumentIo, OpenDocument, Remarks } from 'dsh-plugin-md-editor/client'
import { MAX_NOTE_BYTES, type SavedBeside } from '../../both/contract.ts'

/** A text of the note, and the same without the changes. The two are the same when there are none. */
interface Compared {
  readonly text: string
  readonly before: string
}

/** The changes as one view shows them. */
export class ChangesInView {
  readonly #remarks: Pick<Remarks, 'compare' | 'beforeNow'>
  /** What the Host keeps for a version of the note, as far as this view knows. */
  #kept: Compared & { readonly version: string | undefined } | undefined
  /** What the Host will keep once it has what is being saved. */
  #next: Compared | undefined

  constructor(remarks: Pick<Remarks, 'compare' | 'beforeNow'>) { this.#remarks = remarks }

  /**
   * Show how the note differs from what the Host keeps.
   * @param now - the note as it is saved.
   */
  compare(before: string | undefined, { text, version }: { readonly text: string; readonly version: string | undefined }): void {
    this.#kept = { text, before: before ?? text, version }
    this.#remarks.compare(before)
  }

  /**
   * What to say with this text of the note. Without it, the Host does what it can.
   * @param version - the one it takes the place of.
   */
  toSave(text: string, version: string | undefined): SavedBeside | undefined {
    const kept = this.#kept
    if (kept === undefined) return undefined
    // Nobody else has written the note since there was nothing to see, so the Host has nothing to ask. Most notes are saved like this.
    const isPlain = kept.version === version && kept.before === kept.text
    const before = isPlain ? text : this.#remarks.beforeNow(text)
    this.#next = before === undefined ? undefined : { text, before }
    // The Host takes no more than twice a note at once, and a letter can take three bytes.
    if (isPlain || before === undefined || (text.length + kept.before.length + before.length) * 3 > MAX_NOTE_BYTES * 2) return undefined
    return { was: kept.before, before }
  }

  /** The Host has this text now, as this version. */
  saved(text: string, version: string): void {
    if (this.#next?.text === text) this.#kept = { ...this.#next, version }
  }
}

/**
 * Save the note at once when the user has taken changes back, and when they undo that. Along with what they type next, the
 * Host would not know the text again that it had before.
 * @returns what ends that.
 */
export function saveReverts(remarks: Pick<Remarks, 'getSnapshot' | 'subscribe'>, document: Pick<OpenDocument, 'flush'>): () => void {
  let { reverts } = remarks.getSnapshot()
  return remarks.subscribe(() => {
    const now = remarks.getSnapshot()
    if (now.reverts === reverts) return
    ;({ reverts } = now)
    // The document hears of the text right after this. The state already carries the outcome for the user.
    queueMicrotask(() => { document.flush().catch(() => {}) })
  })
}

/** What to tell the Host besides a text that takes the place of a version. */
export type SaysMore = (text: string, version: string | undefined) => SavedBeside | undefined

export class ShownChanges {
  /** By the path of their note, which can be open in more than one place. */
  readonly #views = new Map<string, readonly ChangesInView[]>()

  /** A view shows the note at a path, until the returned function is called. */
  show(path: string, view: ChangesInView): () => void {
    this.#views.set(path, [...this.#at(path), view])
    return () => {
      const left = this.#at(path).filter(other => other !== view)
      if (left.length === 0) this.#views.delete(path)
      else this.#views.set(path, left)
    }
  }

  /**
   * Disk access for the note at a path that tells the Host of the changes shown there.
   * @param ioWith - gives one that says something more with each text it saves.
   */
  ioFor(path: string, ioWith: (more: SaysMore) => DocumentIo): DocumentIo {
    const io = ioWith((text, version) => {
      for (const view of this.#at(path)) {
        const told = view.toSave(text, version)
        if (told !== undefined) return told
      }
      return undefined
    })
    return {
      ...io,
      write: async (text, version) => {
        const saved = await io.write(text, version)
        if (saved !== undefined) for (const view of this.#at(path)) view.saved(text, saved)
        return saved
      },
    }
  }

  #at(path: string): readonly ChangesInView[] { return this.#views.get(path) ?? [] }
}

export const shownChanges = new ShownChanges()
