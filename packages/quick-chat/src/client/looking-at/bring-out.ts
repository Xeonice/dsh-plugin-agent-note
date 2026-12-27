/** Has the box cover nothing of what the user asks about. */
import { freeOf } from '../../shared-with-plugins/client/clear-of.ts'
import type { Selected } from './piece.ts'
import { openingOf } from './viewers/viewer.ts'

/**
 * Scrolls something to the middle of what the box leaves free. When all of it can be seen as it is, nothing moves.
 * @param box - undefined when there is none.
 */
export function bringOut({ rect, scroller }: Pick<Selected, 'rect' | 'scroller'>, box: DOMRect | undefined): void {
  const at = rect()
  if (at === undefined || scroller === undefined) return
  const whole = openingOf(scroller)
  // A box beside it covers nothing, however far this is scrolled.
  const over = box === undefined || box.left >= at.right || box.right <= at.left ? { top: whole.bottom, bottom: whole.bottom } : box
  const isCovered = at.bottom > over.top && at.top < over.bottom
  if (!isCovered && at.top >= whole.top && at.bottom <= whole.bottom) return
  const { top, bottom } = freeOf(over, whole, at, scroller)
  // Of what is too long to be seen as a whole, the beginning counts.
  scroller.scrollTop += at.top - whole.top - top - Math.max(0, (whole.bottom - whole.top - top - bottom - at.height) / 2)
}
