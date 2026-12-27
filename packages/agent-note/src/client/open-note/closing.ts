/** What closing a comment says about the changes that agents have made for it: the user has seen them, and leaves them as they are. */
import type { RemarksState } from 'dsh-plugin-md-editor/client'
import { changesFor, listed } from '../../../../md-comments/src/shared-with-plugins/client/placed.ts'
import { isWithAgent, type Message, type Thread } from '../../both/contract.ts'

const isDone = ({ outcome, reverted }: Message): boolean => outcome === 'changed' && reverted !== true

/**
 * The changes that are still to be seen when the user closes a comment. Undefined when it is not about any, as with one that
 * an agent has declined.
 */
export function leftAfter(id: string, threads: readonly Thread[], shown: Pick<RemarksState, 'placed' | 'changes'>): readonly string[] | undefined {
  const closed = listed(threads, shown.placed).find(({ thread }) => thread.id === id)
  if (closed === undefined || !isDone(closed.thread.messages.at(-1)!)) return undefined
  // What was changed elsewhere for it, or for all of the note, cannot be told from the rest. Without another comment there is no rest.
  const hasOthers = threads.some(thread => thread.id !== id && thread.resolved !== true && (isWithAgent(thread) || thread.messages.some(isDone)))
  if (closed.thread.passage === undefined || !hasOthers) return []
  const own = changesFor(closed, shown)
  return own.length === 0 ? undefined : shown.changes.filter(change => !own.includes(change)).map(({ id }) => id)
}
