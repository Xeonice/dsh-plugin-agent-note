/** Whether the box over the window is there, and what brought the user to it. */
import type { Selected } from '../looking-at/piece.ts'
import { Store } from '../../../../md-comments/src/shared-with-plugins/client/store.ts'
import type { Standing } from '../chat-box/standing.ts'

/** Another one each time the user turns to the box, or away from it. */
export interface Occasion {
  /** What they have just asked about, which is not to be behind the box. */
  readonly about: Selected | undefined
}

interface Presence {
  readonly isOpen: boolean
  /** Undefined until the user has done something about it. */
  readonly occasion: Occasion | undefined
  /** It is there for what the user has in front of them, and goes with that. */
  readonly isByItself: boolean
}

export class PresenceStore extends Store<Presence> {
  constructor() { super({ isOpen: false, occasion: undefined, isByItself: false }) }

  open(about?: Selected): void { this.set({ isOpen: true, occasion: { about }, isByItself: false }) }
  /** The user has not asked for it, and goes on with what they do. */
  stand(): void { this.set({ isOpen: true, occasion: undefined, isByItself: true }) }
  putAway(): void { this.set({ isOpen: false, occasion: { about: undefined }, isByItself: false }) }
  /** The user goes on elsewhere, and not from what stands in for the box. */
  leave(): void { this.set({ isOpen: false, occasion: undefined, isByItself: false }) }
}

/**
 * Whether there is a place for it on a page.
 * @param panel - what dsh shows in place of a conversation. Null when it shows one.
 * @param hasOther - whether that has such a box already.
 * @param hasContent - whether the user has begun something in it.
 * @param standing - how it goes on in its conversations.
 */
export const hasPlace = (panel: string | null, hasOther: boolean, hasContent: boolean, standing: Standing | undefined): boolean =>
  panel === null || !hasOther && (hasContent || standing !== undefined)
