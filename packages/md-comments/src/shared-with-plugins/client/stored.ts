/** What the page still has after a reload of the browser tab, and some of it also after the user has quit dsh. */

const inTab = (): Storage | undefined => 'sessionStorage' in globalThis ? sessionStorage : undefined
/** It is the same for all tabs, so each goes by its own first. dsh keeps there as well, and there is not much room for both. */
const inAll = (): Storage | undefined => 'localStorage' in globalThis ? localStorage : undefined

/** What was kept, as far as this version knows what to do with it. Undefined leaves it out: it would be in the way again after every start. */
export type Reading<T> = (value: unknown) => T | undefined

/**
 * @param isLasting - a tab that has nothing yet begins with what the last one had.
 * @returns what this browser tab still has after a reload.
 */
export function recall<T>(key: string, read: Reading<T>, isLasting = false): readonly [string, T][] {
  try {
    const kept = JSON.parse(inTab()?.getItem(key) ?? (isLasting ? inAll() : undefined)?.getItem(key) ?? '[]') as unknown
    return listFrom(kept).flatMap((pair): [string, T][] => {
      const [name, value] = listFrom(pair)
      const known = typeof name === 'string' ? read(value) : undefined
      return known === undefined ? [] : [[name as string, known]]
    })
  } catch {
    // Whatever is there was not written by this.
    return []
  }
}

/** @param isLasting - as it was recalled. */
export function remember(key: string, kept: ReadonlyMap<string, unknown>, isLasting = false): void {
  const text = JSON.stringify([...kept])
  for (const storage of [inTab, ...isLasting ? [inAll] : []]) {
    // Without room for it, it is still there until the page is reloaded.
    try { storage()?.setItem(key, text) } catch {}
  }
}

/** Something that is still there after the user has quit dsh, by its name. */
export class Lasting<T> extends Map<string, T> {
  readonly #key: string

  /** @param key - what the browser keeps it under. Every plugin has its own, as each has its own of these. */
  constructor(key: string, read: Reading<T>) {
    super()
    this.#key = key
    for (const [name, value] of recall(key, read, true)) super.set(name, value)
  }

  override set(name: string, value: T): this {
    super.set(name, value)
    remember(this.#key, this, true)
    return this
  }

  override delete(name: string): boolean {
    const had = super.delete(name)
    if (had) remember(this.#key, this, true)
    return had
  }
}

/** The parts of something that may be anything. */
export type Parts = Partial<Record<string, unknown>>

export const partsOf = (value: unknown): Parts => typeof value === 'object' && value !== null ? value as Parts : {}
export const listFrom = (value: unknown): readonly unknown[] => Array.isArray(value) ? value : []
export const isText = (value: unknown): value is string => typeof value === 'string'
export const textFrom = (value: unknown): string | undefined => isText(value) ? value : undefined
