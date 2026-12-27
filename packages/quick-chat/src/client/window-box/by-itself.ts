/**
 * Has the box there beside a file or a website, without the user asking for it: with that in it, and in one line. It goes by
 * what is in front of them until they begin something, and goes away when there is nothing left to be beside.
 */
import type { FrontTab } from '../looking-at/in-front.ts'
import type { GatheredStore, Opening } from './gathered.ts'
import type { PresenceStore } from './presence.ts'

export interface Around {
  readonly presence: Pick<PresenceStore, 'getSnapshot' | 'stand' | 'leave' | 'putAway'>
  readonly gathered: Pick<GatheredStore, 'follow'>
  /** Undefined where there is nothing for the box to be beside. */
  readonly tabNow: () => Pick<FrontTab, 'id' | 'thing'> | undefined
  /** Have the box go on where there is something for the user to come back to. @returns the conversation it writes to. */
  readonly turn: () => string | undefined
  /** What the box is like. */
  readonly begun: () => Opening
  /** Whether the user is in it, or has something in it, or comes back to it for something. */
  readonly isInUse: () => boolean
}

export class ByItself {
  readonly #around: Around
  /** The tabs beside which the user does not want it. */
  readonly #away = new Set<string>()

  constructor(around: Around) { this.#around = around }

  /** Something may have changed: what is in front of the user, or what they have in the box. */
  readonly look = (): void => {
    const { presence, gathered, tabNow, turn, begun, isInUse } = this.#around
    const { isOpen, isByItself } = presence.getSnapshot()
    const tab = tabNow()
    if (isOpen && tab === undefined && isByItself && !isInUse()) {
      presence.leave()
      return
    }
    if (tab?.thing === undefined || !isOpen && this.#away.has(tab.id)) return
    if (!isOpen) {
      turn()
      presence.stand()
    }
    gathered.follow(tab.thing, begun())
  }

  /** The user puts it away, and does not want it back beside this. Beside something else, it is there again. */
  putAway(): void {
    const tab = this.#around.tabNow()
    if (tab !== undefined) this.#away.add(tab.id)
    this.#around.presence.putAway()
  }

  /** The user wants it back. */
  welcome(): void {
    const tab = this.#around.tabNow()
    if (tab !== undefined) this.#away.delete(tab.id)
  }
}
