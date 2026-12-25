/** What the user has begun to write and not finished. Pages come and go meanwhile. */
import type { Anchor } from 'dsh-plugin-md-editor/client'

/** The comment the user is about to make: on a passage, or on the whole file. */
export interface Draft { readonly passage?: Anchor }

/** @returns what this browser tab still has after a reload. */
export function recall<T>(key: string): readonly [string, T][] {
  try {
    return 'sessionStorage' in globalThis ? [...JSON.parse(sessionStorage.getItem(key) ?? '[]') as [string, T][]] : []
  } catch {
    // Whatever is there was not written by this.
    return []
  }
}

export function remember(key: string, kept: ReadonlyMap<string, unknown>): void {
  // Without room for it, it is still there until the page is reloaded.
  try { sessionStorage.setItem(key, JSON.stringify([...kept])) } catch {}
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

/** What is in the fields, by the name of the field. */
export class Fields extends Map<string, string> {
  readonly #key: string

  /** @param key - what the browser keeps it under. Every plugin has its own, as each has its own of these. */
  constructor(key: string) {
    super()
    this.#key = key
    for (const [name, text] of recall<string>(key)) super.set(name, text)
  }

  override set(name: string, text: string): this {
    super.set(name, text)
    remember(this.#key, this)
    return this
  }

  override delete(name: string): boolean {
    const had = super.delete(name)
    if (had) remember(this.#key, this)
    return had
  }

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
