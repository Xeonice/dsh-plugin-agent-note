/**
 * What the tools say when something is done to a note, and what a conversation reads from that where the reply is all it
 * has: an agent that comes through another program has only that put on record of its calls.
 */
import type { Deed } from './contract.ts'

export const replies = {
  wrote: (path: string): string => `Created note ${path}`,
  rewrote: (path: string): string => `Updated note ${path}`,
  edited: (path: string, count: number): string => `Edited note ${path}${count === 1 ? '' : ` in ${count} places`}`,
  moved: (path: string): string => `The note is at ${path} now. Read it there before changing it.`,
  trashed: (path: string): string => `Moved the note to the trash. To bring it back, restore ${path}`,
  restored: (path: string): string => `Restored the note to ${path}`,
  answered: (rest: string): string => `Replied. ${rest}`,
  asked: (id: string): string => `Left the question as comment ${id}. The user sees it beside the note.`,
}

/** As `replies` has them, in the same order. */
const READ: Readonly<Record<Extract<Deed, keyof typeof replies>, RegExp>> = {
  wrote: /^Created note (.+\.md)$/,
  rewrote: /^Updated note (.+\.md)$/,
  edited: /^Edited note (.+\.md)(?: in (\d+) places)?$/,
  moved: /^The note is at (.+\.md) now\. Read it there before changing it\.$/,
  trashed: /^Moved the note to the trash\. To bring it back, restore (.+\.md)$/,
  restored: /^Restored the note to (.+\.md)$/,
  asked: /^Left the question as comment \S+\. The user sees it beside the note\.$/,
}
const ANSWERED = /^Replied\. /

export interface Reply {
  /** `answered`: a comment was. What became of that, the reply does not say. */
  readonly did: keyof typeof READ | 'answered'
  /** Where the note is now, as far as the reply says so. */
  readonly path?: string
  readonly count?: number
}

/** @returns undefined when it says nothing that shows in a note. */
export function readReply(text: string): Reply | undefined {
  const said = text.trim()
  if (ANSWERED.test(said)) return { did: 'answered' }
  for (const did of Object.keys(READ) as (keyof typeof READ)[]) {
    const [found, path, count] = READ[did].exec(said) ?? []
    if (found !== undefined) return { did, ...path === undefined ? {} : { path }, ...count === undefined ? {} : { count: Number(count) } }
  }
  return undefined
}
