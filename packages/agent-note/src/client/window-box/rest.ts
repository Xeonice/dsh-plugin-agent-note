/** Where the box over the window rests until the user moves it: in the lower right corner, or over what it would cover there that the user needs. */
import { Store } from '../../../../md-comments/src/shared-with-plugins/client/store.ts'
import { isDrawn } from '../looking-at/viewers/viewer.ts'
import { isOwn, ownNow } from './own.ts'
import { onPageChange } from './page-changes.ts'

interface Size { readonly width: number; readonly height: number }
interface Block { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number }

/** What is always left free around the box, */
export const ROOM = 16
/** more of it above, where dsh has buttons, and where the desktop app has those of the window over everything, */
export const TOP = 44
/** below what dsh says it has over all of its page, as on Windows, */
export const BARS = '--dsh-frame-chrome-top'
/** and below it as long as the user has not moved it. */
const BELOW = 64
/** From the box to what it makes room for. */
const GAP = 14
/** All of a conversation, */
const OPEN = 360
/** and what is left of that where there is no room for it. With less, there would be no line of it to read. */
const LEAST_OPEN = 240
/** What is there before the page is asked. */
const ROUND: Size = { width: 44, height: 44 }

export interface Resting {
  /** How far the box is from the lower edge of the window. */
  readonly below: number
  /** How high there is room for it. */
  readonly room: number
}

/**
 * The lowest place where the box covers none of them, or the one with the most room when it is too high for any.
 * @param blocks - what is not to be covered.
 * @param top - how far from the upper edge of the window it has to stay.
 */
export function restOver(blocks: readonly Block[], { width, height }: Size, box: Size, top = TOP): Resting {
  const inReach = blocks.filter(({ left, right }) => right > width - ROOM - box.width && left < width - ROOM)
  const roomOver = (foot: number): number => foot - Math.max(top, ...inReach.filter(({ top }) => top < foot).map(({ bottom }) => bottom + GAP))
  const places = [BELOW, ...inReach.map(({ top }) => Math.ceil(height - top + GAP))].filter(below => below >= BELOW)
    .map(below => ({ below, room: roomOver(height - below) })).toSorted((one, other) => one.below - other.below)
  return places.find(({ room }) => room >= box.height) ?? places.reduce((most, place) => place.room > most.room ? place : most)
}

/** How high the box is there with all of a conversation. */
export const openHeight = ({ room }: Resting): number => Math.max(LEAST_OPEN, Math.min(OPEN, room))

/** dsh's own message field, with what stands around it. */
const FIELD = '[data-composer-seat]'
/** On a page without a conversation yet, that is in the middle, and has a title above the field that may well be covered. */
const TITLED = '[class*="_composerHero"] [data-composer-card]'
/** Leads back to the end of the conversation, right above the field. */
const TO_END = '[data-conversation-scroll] button[class*="_toBottom"]'
/** What can be done with all comments on a text, below them. */
const FOOT = '.md-comments-foot'

/** A conversation in the box has some of these as well. */
const outside = (selector: string): readonly Element[] => [...document.querySelectorAll(selector)].filter(element => !isOwn(element))

function blockOf(field: Element): Block {
  const [{ left, right, top, bottom }, titled] = [field.getBoundingClientRect(), field.querySelector(TITLED)?.getBoundingClientRect()]
  return titled === undefined ? { left, right, top, bottom } : { left, right, top: titled.top, bottom: titled.bottom }
}

const barsNow = (): number => Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue(BARS)) || 0

/** An open one is as high as it gets, and may be that high again elsewhere. */
function sizeOf(own: HTMLElement | undefined): Size {
  return own === undefined ? ROUND : { width: own.offsetWidth, height: own.matches('[data-open]') ? OPEN : own.offsetHeight }
}

export class Rest extends Store<Resting> {
  readonly #isCovered: () => boolean

  /** @param isCovered - whether something else is over all of the conversation, and so over its field. */
  constructor(isCovered: () => boolean) {
    super({ below: BELOW, room: OPEN })
    this.#isCovered = isCovered
  }

  /**
   * Look again whenever the page has changed, or any of it has got another size.
   * @returns what ends that.
   */
  follow(): () => void {
    let seen: readonly Element[] = []
    const look = (): void => {
      const own = ownNow()
      const [fields, others] = [this.#isCovered() ? [] : outside(FIELD), [...this.#isCovered() ? [] : outside(TO_END), ...outside(FOOT).filter(isDrawn)]]
      const now = [...own === undefined ? [] : [own], ...fields, ...others]
      if (now.length !== seen.length || now.some((element, at) => element !== seen[at])) {
        sizes.disconnect()
        for (const element of now) sizes.observe(element)
        seen = now
      }
      const { below, room } = restOver([...fields.map(blockOf), ...others.map(other => other.getBoundingClientRect())], { width: innerWidth, height: innerHeight }, sizeOf(own), TOP + barsNow())
      const before = this.getSnapshot()
      if (below !== before.below || room !== before.room) this.set({ below, room })
    }
    const sizes = new ResizeObserver(look)
    const stop = onPageChange(look)
    look()
    return () => {
      stop()
      sizes.disconnect()
    }
  }
}
