/** What is beside the open note, as the Host last reported it, and how the page puts it next to the text. */
import type { PlacedComment, RemarksState, TextChange } from 'dsh-plugin-md-editor/client'
import { isWaiting, type MarginChange, type MarginNow, type Thread } from '../shared.ts'
import type { NoteApi } from './io.ts'
import { Store } from './library.ts'

/** The margin of one note; undefined until something is known of it. */
export class NoteMargin extends Store<MarginNow | undefined> {
  readonly #api: Pick<NoteApi, 'margin' | 'changeMargin'>
  readonly #path: string
  /** Goes up with every answer and every change under way. What was asked before that may be older. */
  #turn = 0

  /** @param known - what it was when the note was somewhere else. */
  constructor(api: Pick<NoteApi, 'margin' | 'changeMargin'>, path: string, known?: MarginNow) {
    super(known)
    this.#api = api
    this.#path = path
  }

  /** Read it again. A failure leaves what is there: the text of the note says what is wrong, and the next event asks again. */
  readonly refresh = async (): Promise<void> => {
    const turn = this.#turn += 1
    const margin = await this.#api.margin(this.#path).catch(() => undefined)
    if (margin !== undefined && this.#turn === turn) this.set(margin)
  }

  /** @returns the id of a comment that was added. */
  async change(change: MarginChange): Promise<string | undefined> {
    this.#turn += 1
    try {
      const { id, ...margin } = await this.#api.changeMargin(this.#path, change)
      this.#turn += 1
      this.set(margin)
      return id
    } catch (error: unknown) {
      void this.refresh()
      throw error
    }
  }
}

/** A thread and where it is in the text. */
export interface Placed {
  readonly thread: Thread
  /** Not set for a comment on the whole note, and for one whose text is gone. */
  readonly from?: number
  readonly to?: number
  /** Its text is not there any more, or in several places. */
  readonly isLost: boolean
}

/** Open threads as the column lists them: what waits for the user first, then as the text goes, and last those that lost their text. */
export function listed(threads: readonly Thread[], placed: readonly PlacedComment[]): Placed[] {
  const places = new Map(placed.map(comment => [comment.id, comment]))
  return threads.filter(({ resolved }) => resolved !== true).map((thread): Placed => {
    const place = places.get(thread.id)
    if (thread.passage === undefined) return { thread, isLost: false }
    // Without an editor there is nothing to look for it in yet.
    return place === undefined ? { thread, isLost: false } : 'from' in place ? { thread, from: place.from, to: place.to, isLost: false } : { thread, isLost: true }
  }).sort((a, b) => Number(isWaitingQuestion(b.thread)) - Number(isWaitingQuestion(a.thread)) || Number(a.isLost) - Number(b.isLost) || (a.from ?? -1) - (b.from ?? -1))
}

/** Whether an agent cannot go on before the user has decided something. */
export const isWaitingQuestion = (thread: Thread): boolean => isWaiting(thread) && thread.messages.at(-1)!.outcome === 'question'

/** The changes in the text a thread is about, which the user may take back from there. */
export function changesFor({ from, to }: Pick<Placed, 'from' | 'to'>, { changes }: Pick<RemarksState, 'changes'>): TextChange[] {
  return from === undefined || to === undefined ? [] : changes.filter(change => change.from <= to && change.to >= from)
}
