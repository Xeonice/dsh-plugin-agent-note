/** What the page keeps for each thing the user can say something about, by its id. Things go elsewhere, and what is kept for them goes along. */
import { recall, remember, type Reading } from '../../../../md-comments/src/shared-with-plugins/client/stored.ts'
import { Store } from '../../../../md-comments/src/shared-with-plugins/client/store.ts'

/** The id by now of what had this one. */
export type PlaceOf = (id: string) => string

/** Something there is one of for each subject at most. */
export class BySubject<T> extends Store<ReadonlyMap<string, T>> {
  readonly #key: string | undefined

  /** @param kept - set to have it after a reload as well, and after the user has quit dsh. What they have written for a conversation is to get to that one then. */
  constructor(kept?: { readonly key: string; readonly read: Reading<T> }) {
    super(new Map(kept && recall(kept.key, kept.read, true)))
    this.#key = kept?.key
  }

  protected override set(value: ReadonlyMap<string, T>): void {
    if (this.#key !== undefined) remember(this.#key, value, true)
    super.set(value)
  }

  of(id: string): T | undefined { return this.getSnapshot().get(id) }

  /** @param value - undefined when there is none any more. */
  put(id: string, value: T | undefined): void {
    if (this.of(id) === value) return
    const next = new Map(this.getSnapshot())
    if (value === undefined) next.delete(id)
    else next.set(id, value)
    this.set(next)
  }

  /** Subjects are elsewhere now. */
  move(placeOf: PlaceOf): void {
    const next = new Map(this.getSnapshot())
    if (moveKeys(next, placeOf)) this.set(next)
  }
}

/** The id a name starts with. One subject can have several fields, told apart by what comes behind it. */
export const idIn = (name: string): string => name.split('\0', 1)[0]!

/**
 * Take along what is kept for subjects that are elsewhere now, under names that start with their ids.
 * @returns whether there was any.
 */
export function moveKeys<T>(kept: Map<string, T>, placeOf: PlaceOf): boolean {
  const going = [...kept].map(([name, value]) => ({ name, value, to: placeOf(idIn(name)) + name.slice(idIn(name).length) })).filter(({ name, to }) => name !== to)
  for (const { name } of going) kept.delete(name)
  for (const { to, value } of going) kept.set(to, value)
  return going.length > 0
}
