/** How the page puts comments next to the text. */
import type { PlacedComment, RemarksState, TextChange } from 'dsh-plugin-md-editor/client'
import { isWaiting, type Thread } from '../both/threads.ts'

/** A thread and where it is in the text. */
export interface Placed {
  readonly thread: Thread
  /** Not set for a comment on the whole file, and for one whose text is gone. */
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
