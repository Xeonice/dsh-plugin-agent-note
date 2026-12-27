/** How the box stands in what is around it. A page that has one of its own differs in that from the whole window. */
import type { ReactNode } from 'react'
import type { PlaceStore } from './place.ts'

/** Something the user can add to the message, besides pictures of their own. */
export interface Offer {
  readonly id: string
  readonly icon: ReactNode
  readonly label: string
  readonly onPick: () => void
}

/** The same object as long as nothing in it has changed. */
export interface Setting {
  /** Where the user has put the box. */
  readonly place: PlaceStore
  /** Whether what is under the box fades out towards the lower edge. */
  readonly hasFade: boolean
  /** Whether pictures can be dropped anywhere on the page while the conversation is open, and not on the box only. */
  readonly takesAllDrops: boolean
  /** Whether dsh can open files beside what is under the box. Names of files in the conversation then do what they do in dsh. */
  readonly opensBeside: boolean
  /** With any of these, the button to add pictures opens a menu, and they come first in it. */
  readonly offers: readonly Offer[]
  /**
   * The conversation that dsh itself shows on the page. It has one message field of dsh's, and that has to be there. So the box
   * does without: what the agent asks is answered there, and where this dsh does not let go of the field, only one line shows.
   */
  readonly shownByDsh: string | undefined
  /** Whether all of a conversation shows from the beginning, if it was sent something from here. */
  readonly isOpenAtFirst: boolean
  /**
   * Put all of the box away, which takes the place of only hiding the conversation. Undefined where it always stays. What the
   * user has begun is kept. If they have seen what came of a message and have not begun another one, that starts a new
   * conversation, as far as it is up to the box: a `last` of the subject's own would bring back the one before.
   */
  readonly onPutAway: (() => void) | undefined
  /** Whether the user has gone on to something it is not to cover. It is put away then, as they would do it. */
  readonly isInTheWay: boolean
}
