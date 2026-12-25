/** What the user has begun to write and not finished. Pages come and go meanwhile. */
import type { Anchor } from 'dsh-plugin-md-editor/client'
import { anchorFrom } from '../both/threads.ts'
import { Lasting, partsOf, textFrom } from './stored.ts'

/** The comment the user is about to make: on a passage, or on the whole file. */
export interface Draft { readonly passage?: Anchor }

/** Without the passage it was begun on, what is written in it would be about something else. */
export function draftFrom(value: unknown): Draft | undefined {
  const { passage } = partsOf(value)
  const anchor = anchorFrom(passage)
  if (passage !== undefined && anchor === undefined || typeof value !== 'object' || value === null) return undefined
  return anchor === undefined ? {} : { passage: anchor }
}

/** What the user has asked for and has got by now. */
const got = new WeakSet<object>()

/**
 * Whether a field takes the keyboard. One that is only back, with its page or after a reload, leaves it wherever the
 * user is writing by then.
 * @param occasion - another object each time the user asks for the field, or undefined when they have not.
 */
export function takesKeyboard(occasion: object | undefined): boolean {
  if (occasion === undefined || got.has(occasion)) return false
  got.add(occasion)
  return true
}

/** What is in the fields, by the name of the field. Nobody has to write that twice, so it is still there after the user has quit dsh. */
export class Fields extends Lasting<string> {
  /** @param key - as for all that lasts. */
  constructor(key: string) { super(key, textFrom) }

  /**
   * Put down what is in a field.
   * @param unchanged - what it says when nobody has written in it.
   */
  keep(name: string, text: string, unchanged = ''): void {
    if (text === unchanged) this.delete(name)
    else this.set(name, text)
  }

  /**
   * Go on in another field with what was begun in one that has no use any more.
   * @returns whether there is anything in the other one now.
   */
  move(from: string, to: string): boolean {
    const text = [this.get(to), this.get(from)].filter(text => text !== undefined && text.trim() !== '').join('\n\n')
    this.delete(from)
    if (text !== '') this.set(to, text)
    return text !== ''
  }
}

/** Name of the field for a comment, for something else about it, or for a new one. */
export const fieldOf = (file: string, id: string, kind = 'add'): string => [file, id, kind].join('\0')

/** The id a passage has in the text while the user writes the comment on it. */
export const DRAFT = 'draft'
