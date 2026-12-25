/** Where the user has put the box. */
import { Store } from '../../../../md-comments/src/shared-with-plugins/client/store.ts'

/** As shares of the room there is, which is not always the same. */
export interface Place {
  /** Of what the box leaves free beside it, how much is on its left. */
  readonly x: number
  /** Of the height, how much is below the box. It takes less when there is not that much left. */
  readonly y: number
}

const MIDDLE = 0.5
/** At the lower end. */
export const LOWEST = 0

/** Where a box can be before the user has moved it. */
export const LOWER_MIDDLE: Place = { x: MIDDLE, y: LOWEST }
export const LOWER_RIGHT: Place = { x: 1, y: LOWEST }

/** The user means the middle, or an edge, when they come this close to it. */
const NEAR = 8

/** With this much free below the box, the last line of what is under it can be there, and not behind the box. */
export const ROOM_FOR_LINE = 64
/** And with this much above it, the title. */
export const ROOM_FOR_TITLE = 44
/** What the box is high while it is nothing but the line to write in. */
const CLOSED = 44

interface Size {
  readonly width: number
  readonly height: number
}

/**
 * The place of a box that is put somewhere, as far as there is room for it.
 * @param left - what is to be free on its left.
 * @param below - what is to be free below it.
 * @param before - says where it is in a direction in which there is nowhere to go.
 */
export function placeAt(left: number, below: number, room: Size, box: Size, before: Place): Place {
  const [beside, over] = [room.width - box.width, room.height - box.height]
  const [x, y] = [Math.min(Math.max(left, 0), beside), Math.min(Math.max(below, 0), over)]
  // An open box can be at the upper end for its size only. Once closed it goes back up, unless the user has moved it from there.
  const was = before.y === LOWEST ? 0 : Math.max(before.y * room.height, ROOM_FOR_LINE)
  const isHeldDown = was > over - NEAR && below - over < NEAR
  return {
    x: beside < 2 * NEAR ? before.x : Math.abs(x - beside / 2) < NEAR ? MIDDLE : x < NEAR ? 0 : beside - x < NEAR ? 1 : x / beside,
    // At the upper end it stays there, also when it gets lower.
    y: over < 2 * NEAR ? before.y : y < NEAR ? LOWEST : over - y < NEAR ? isHeldDown ? was / room.height : 1 : y / room.height,
  }
}

/**
 * Where a box stays that is let go of: at an end, or as far from it as the text needs there.
 * @param height - of the room.
 */
export function restOf({ x, y }: Place, height: number): Place {
  const [below, above] = [y * height, (1 - y) * height - CLOSED]
  // The room below gets less with a lower window. The stylesheet does not let it get too little.
  return { x, y: below < ROOM_FOR_LINE / 2 ? LOWEST : above < ROOM_FOR_TITLE / 2 ? 1 : Math.min(y, 1 - (CLOSED + ROOM_FOR_TITLE) / height) }
}

const isShare = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= 1

/** One for all that a box is over in turn, and for good, like the other things about how the page looks. */
export class PlaceStore extends Store<Place> {
  /** Where the box is until the user moves it, and after they have put it back. It is this very object only then: they can also move it to the same shares. */
  readonly home: Place
  readonly #key: string

  constructor(key: string, home: Place) {
    super(PlaceStore.#read(key) ?? home)
    this.home = home
    this.#key = key
  }

  put(place: Place): void {
    this.set(place)
    // Without room for it, it is still there until the page is reloaded.
    try {
      if (place === this.home) localStorage.removeItem(this.#key)
      else localStorage.setItem(this.#key, JSON.stringify(place))
    } catch {}
  }

  static #read(key: string): Place | undefined {
    try {
      const { x, y } = JSON.parse(localStorage.getItem(key) ?? '{}') as Partial<Place>
      return isShare(x) && isShare(y) ? { x, y } : undefined
    } catch {
      return undefined
    }
  }
}
