/**
 * Where the box over the window rests until the user moves it: in the lower right corner, or over what it would cover there
 * that the user needs. Beside a file or a website, it is at the lower edge of that and nearly as wide, and that ends above it.
 */
import type { PlaceStore } from '../../shared-with-plugins/client/place.ts'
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
/** From the box to the end of the text above it. */
const ABOVE = 12
/** All of a conversation, */
const OPEN = 360
/** and what is left of that where there is no room for it. With less, there would be no line of it to read. */
const LEAST_OPEN = 240
/** What is there before the page is asked. */
const ROUND: Size = { width: 44, height: 44 }
/** Wider than that, no line in it is easy to read, */
const WIDEST = 760
/** and with less, it has no room for what it is used with. */
const NARROWEST = 240

export interface Resting {
  /** How far the box is from the lower edge of the window. */
  readonly below: number
  /** How high there is room for it. */
  readonly room: number
  /** Undefined where nothing around it says so. */
  readonly beside: Beside | undefined
}

/** How the box fits into what it is beside. */
export interface Beside {
  readonly width: number
  /** From the right edge of the window. */
  readonly right: number
}

/** @param whole - how wide the window is. */
export function besideOf({ left, right }: Pick<Block, 'left' | 'right'>, whole: number): Beside {
  const width = Math.max(NARROWEST, Math.min(WIDEST, right - left - 2 * ROOM))
  return { width, right: Math.max(ROOM, whole - right + (right - left - width) / 2) }
}

/**
 * The lowest place where the box covers none of them, or the one with the most room when it is too high for any.
 * @param blocks - what is not to be covered.
 * @param top - how far from the upper edge of the window it has to stay.
 */
export function restOver(blocks: readonly Block[], { width, height }: Size, box: Size, top = TOP): Pick<Resting, 'below' | 'room'> {
  const inReach = blocks.filter(({ left, right }) => right > width - ROOM - box.width && left < width - ROOM)
  const roomOver = (foot: number): number => foot - Math.max(top, ...inReach.filter(({ top }) => top < foot).map(({ bottom }) => bottom + GAP))
  const places = [BELOW, ...inReach.map(({ top }) => Math.ceil(height - top + GAP))].filter(below => below >= BELOW)
    .map(below => ({ below, room: roomOver(height - below) })).toSorted((one, other) => one.below - other.below)
  return places.find(({ room }) => room >= box.height) ?? places.reduce((most, place) => place.room > most.room ? place : most)
}

/** How high the box is there with all of a conversation. */
export const openHeight = ({ room }: Pick<Resting, 'room'>): number => Math.max(LEAST_OPEN, Math.min(OPEN, room))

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

/** Keeps the end of a file free for the box, which is over it there. */
const UNDER = 'data-quick-chat-under'

function leaveRoom(body: HTMLElement, height: number): void {
  body.setAttribute(UNDER, '')
  body.style.setProperty('--quick-chat-under', `${height}px`)
}

function takeRoom(body: HTMLElement): void {
  body.removeAttribute(UNDER)
  body.style.removeProperty('--quick-chat-under')
}

interface Page {
  /** Whether something else is over all of the conversation, and so over its field. */
  readonly isCovered: () => boolean
  /** The file or website that the box is beside. Undefined when that has a window of its own, or there is none. */
  readonly beside: () => HTMLElement | undefined
  readonly place: PlaceStore
}

export class Rest extends Store<Resting> {
  readonly #page: Page

  constructor(page: Page) {
    super({ below: BELOW, room: OPEN, beside: undefined })
    this.#page = page
  }

  /**
   * Look again whenever the page has changed, or any of it has got another size.
   * @returns what ends that.
   */
  follow(): () => void {
    const { isCovered, beside: besideNow, place } = this.#page
    let seen: readonly Element[] = []
    let under: HTMLElement | undefined
    /** Of the box without all of a conversation. That comes and goes, and the text would jump each time. */
    let low = 0
    const look = (): void => {
      const own = ownNow()
      const body = besideNow()
      const [fields, others] = [isCovered() ? [] : outside(FIELD), [...isCovered() ? [] : outside(TO_END), ...outside(FOOT).filter(isDrawn)]]
      const now = [own, body, ...fields, ...others].filter(element => element !== undefined)
      if (now.length !== seen.length || now.some((element, at) => element !== seen[at])) {
        sizes.disconnect()
        for (const element of now) sizes.observe(element)
        seen = now
      }
      const isBox = own?.matches('.quick-chat-box') === true
      if (isBox && !own.matches('[data-open]')) low = own.offsetHeight
      const hasRoom = isBox && low > 0 && body !== undefined && place.getSnapshot() === place.home ? body : undefined
      if (under !== hasRoom && under !== undefined) takeRoom(under)
      under = hasRoom
      if (under !== undefined) leaveRoom(under, ROOM + low + ABOVE)
      const [top, height] = [TOP + barsNow(), innerHeight]
      const next: Resting = isBox && body !== undefined ? { below: ROOM, room: height - ROOM - top, beside: besideOf(body.getBoundingClientRect(), innerWidth) }
        : { ...restOver([...fields.map(blockOf), ...others.map(other => other.getBoundingClientRect())], { width: innerWidth, height }, sizeOf(own), top), beside: undefined }
      const before = this.getSnapshot()
      if (next.below !== before.below || next.room !== before.room || next.beside?.width !== before.beside?.width || next.beside?.right !== before.beside?.right) this.set(next)
    }
    const sizes = new ResizeObserver(look)
    const stops = [onPageChange(look), place.subscribe(look)]
    look()
    return () => {
      for (const stop of stops) stop()
      sizes.disconnect()
      if (under !== undefined) takeRoom(under)
    }
  }
}
