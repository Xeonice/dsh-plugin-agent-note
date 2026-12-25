/** Where the small bar stands that is offered for what the user has selected. */

type Block = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>
interface Size { readonly width: number; readonly height: number }

/** Between the bar and what it is for. */
const GAP = 6
const EDGE = 8

/**
 * Above the middle of it, or below where there is no room for that.
 * @param selected - what is to be seen of it.
 * @param room - what it scrolls in.
 * @param over - what covers a part of the page, if anything does. The bar is beside that where some of what is selected is.
 */
export function besideOf(selected: Block, room: Block, bar: Size, window: Size, over?: Block): { readonly left: number; readonly top: number } {
  const above = selected.top - bar.height - GAP
  const middle = (selected.left + selected.right - bar.width) / 2
  const left = Math.max(EDGE, Math.min(middle, window.width - bar.width - EDGE))
  const top = above >= Math.max(room.top, 0) ? above : Math.max(room.top, Math.min(selected.bottom + GAP, Math.min(room.bottom, window.height) - bar.height - EDGE))
  if (over === undefined || !overlap({ left, right: left + bar.width, top, bottom: top + bar.height }, over)) return { left, top }
  const [before, behind] = [over.left - bar.width - GAP, over.right + GAP]
  const isBefore = selected.left < over.left && before >= Math.max(room.left, 0)
  const isBehind = selected.right > over.right && behind + bar.width <= Math.min(room.right, window.width)
  return { left: isBefore ? before : isBehind ? behind : left, top }
}

export const overlap = (one: Block, other: Block): boolean => one.left < other.right && one.right > other.left && one.top < other.bottom && one.bottom > other.top
