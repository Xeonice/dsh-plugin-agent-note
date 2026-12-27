/** What the box asks of whatever it is over. It knows of that only what is said here. */
import type { ReactNode } from 'react'
import type { Parcel } from './outgoing.ts'

/** What the box is over, as it is while it is drawn. */
export interface Subject {
  /**
   * Tells it from everything else that a box can be over, of any kind. What was there first has bare paths, and any other
   * kind says first what it is, as in `pdf:/work/a.pdf`. The box takes another id for the same thing in another place, and
   * goes on with it, as the user may be in the middle of a word. What is kept under the old one was moved by then, with
   * `Talk.move` and by whoever has `Kept`. Another thing needs another box: give `ChatBox` a `key` that stays when the thing
   * moves. Without that, pictures that are still being read, and what is said about the last try, would go to the wrong one.
   */
  readonly id: string
  /** Directory of the workspace it belongs to, whose conversations are named first and where a new one starts. */
  readonly root: string | undefined
  /** The conversation the user has written to about it last, as far as it knows itself. */
  readonly last: string | undefined
  /** Other conversations that wait for the user beside it, the one that matters most first. */
  readonly askers: readonly string[]
  /** What goes with the next message, besides text and pictures. */
  readonly enclosures: readonly Enclosure[]
  /** What the empty field says before there is a conversation. */
  readonly invite: string
  /** Said when the agent of the chosen conversation cannot use the tools that plugins bring. Undefined when it does without. */
  readonly withoutTools: string | undefined
  /**
   * Put a message together at the last moment. It is called as it was when the user pressed send, so what goes along is what
   * they saw. What saving may change is read after that. Nothing is sent when it throws, for which it has a `WordedError`.
   * @param text - what the user has written. May be empty when one of the enclosures is enough.
   * @param where - tells its id by now.
   */
  readonly pack: (text: string, where: () => string) => Promise<Parcel>
  /** Another conversation is the one about it now. Undefined while there is no place to keep that, and asked again as soon as there is. */
  readonly onSession: ((session: string) => void) | undefined
  /** Put what would go with the next message into dsh's own field of the conversation on its page, where the user goes on. Undefined where dsh shows none beside this. */
  readonly onHandOver?: (session: string) => void
}

/** What several things of one sort are called together, where a name for each would be too much. */
export interface Kind {
  readonly id: string
  readonly icon: ReactNode
  /** @param count - as it is to be read. */
  readonly all: (count: string) => string
  /** Whether they have a colour where they are, which their icon gets too. */
  readonly isMarked?: boolean
}

/** Something that goes with the message, as the user sees it above the field. */
export interface Enclosure {
  /** Tells it from the others. */
  readonly id: string
  /** Undefined for a file, and for what is like one: they are named as long as there is room. */
  readonly kind?: Kind
  readonly icon: ReactNode
  readonly label: string
  /** Comes behind the label and tells it from others that have the same. A long label is cut, and this is not. */
  readonly spot?: string
  /** All of it, where the label is only the beginning. */
  readonly title?: string
  /** What else there is to say of it where several are listed, as the folder of a file. */
  readonly detail?: string
  /** What the button says that takes it out, if that is not just taking it out. */
  readonly dropLabel?: string
  /** Whether it can go without a word from the user. */
  readonly isEnough: boolean
  /** The user has not put it there. */
  readonly isByItself?: boolean
  /** Show it where it is. The box leaves the focus to whoever does that. */
  readonly onPress?: () => void
  /** Leave it out. Several of them can go one right after the other. The box takes back what it says about the last try then, and has the focus. */
  readonly onDrop: () => void
}

/** What scrolls under the box. */
export interface Underneath {
  readonly scroller: HTMLElement
  /** Where the first of what it shows is on the screen by now, without what may be out of sight. */
  readonly contentTop: () => number
}

/**
 * Finds that in the element the box is in. The box keeps to it from the first time it is drawn, so this is the same function each time.
 * @returns undefined when nothing has to come out from behind the box.
 */
export type FindUnderneath = (frame: HTMLElement) => Underneath | undefined
