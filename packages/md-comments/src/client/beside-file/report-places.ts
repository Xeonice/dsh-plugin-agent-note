/** Keeping comments with the text they are on while that changes: what the Host is told, and when it may be. */
import type { Anchor, OpenDocument } from 'dsh-plugin-md-editor/client'
import type { FileChange } from '../../both/contract.ts'
import type { Thread } from '../../shared-with-plugins/both/threads.ts'

/** Comments whose text is described in another way now, as the editor finds them. */
type Moved = readonly { readonly id: string; readonly anchor: Anchor }[]

/**
 * Whether what the user sees is what the file says. What they have not saved yet is not there for an agent, and what
 * could not be read again may have changed: whoever saw that has told the Host already.
 */
export function isAsOnDisk({ phase, save, stale }: Pick<ReturnType<OpenDocument['getSnapshot']>, 'phase' | 'save' | 'stale'>): boolean {
  return phase === 'ready' && save === 'saved' && stale === undefined
}

/** Where the comments the Host knows are by now. Undefined when it knows that. */
export function placesNow(moved: Moved, threads: readonly Thread[]): FileChange | undefined {
  const known = moved.filter(({ id }) => threads.some(thread => thread.id === id))
  return known.length === 0 ? undefined : { kind: 'place', passages: Object.fromEntries(known.map(({ id, anchor }) => [id, anchor])) }
}

/**
 * A comment that is made, on its text as it is now: the user may have changed that since they began to write.
 * @param draft - what the editor calls it until it is made.
 */
export function madeNow(change: Extract<FileChange, { kind: 'add' }>, moved: Moved, draft: string): FileChange {
  const now = moved.find(({ id }) => id === draft)
  return now === undefined ? change : { ...change, passage: now.anchor }
}
