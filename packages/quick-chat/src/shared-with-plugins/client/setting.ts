/** How the box stands in what is around it. A page that has one of its own differs in that from the whole window. */
import type { ReactNode } from 'react'
import type { PlaceStore } from './place.ts'

/** Something the user can have go with the message, and may well want to. */
export interface Offer {
  readonly icon: ReactNode
  readonly label: string
  /** All of it, where the label is only the beginning. */
  readonly title?: string
  readonly onPick: () => void
}

/** The same object as long as nothing in it has changed. */
export interface Setting {
  /** Where the user has put the box. */
  readonly place: PlaceStore
  /** Whether what is under the box fades out towards the lower edge. */
  readonly hasFade: boolean
  /** Whether dsh can open files beside what is under the box. Names of files in the conversation then do what they do in dsh. */
  readonly opensBeside: boolean
  readonly offer: Offer | undefined
  /** Have a file of the user's go with the message by its path, where the browser knows that. Undefined to send a copy. */
  readonly onFile: ((path: string) => void) | undefined
  /**
   * The conversation that dsh itself shows on the page. It has one message field, which is there. So it is never the one in
   * the box: when the user turns to it, what they have begun goes on there.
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
