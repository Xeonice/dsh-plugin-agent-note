/** Whether the box over the window is there, and what brought the user to it. */
import type { Selected } from '../looking-at/piece.ts'
import { Store } from '../../../../md-comments/src/shared-with-plugins/client/store.ts'
import type { Standing } from '../quick-chat/standing.ts'

/** Another one each time the user turns to the box, or away from it. */
export interface Occasion {
  /** What they have just asked about, which is not to be behind the box. */
  readonly about: Selected | undefined
}

interface Presence {
  readonly isOpen: boolean
  /** Undefined until the user has done something about it. */
  readonly occasion: Occasion | undefined
}

export class PresenceStore extends Store<Presence> {
  constructor() { super({ isOpen: false, occasion: undefined }) }

  open(about?: Selected): void { this.set({ isOpen: true, occasion: { about } }) }
  putAway(): void { this.set({ isOpen: false, occasion: { about: undefined } }) }
  /** The user goes on elsewhere, and not from what stands in for the box. */
  leave(): void { this.set({ isOpen: false, occasion: undefined }) }
}

/** The page with the notes, each of which has a box of its own. */
const NOTES = 'agent-notes'

/**
 * Whether there is a place for it on a page.
 * @param panel - what dsh shows in place of a conversation. Null when it shows one.
 * @param hasContent - whether the user has begun something in it.
 * @param standing - how it goes on in its conversations.
 */
export const hasPlace = (panel: string | null, hasContent: boolean, standing: Standing | undefined): boolean =>
  panel === null || panel !== NOTES && (hasContent || standing !== undefined)
