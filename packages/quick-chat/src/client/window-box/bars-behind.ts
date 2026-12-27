/** Brings the bars that others have for selected text out from behind the box: that of our editor, and that of dsh in conversations. */
import { bringOut } from '../looking-at/bring-out.ts'
import { onScreen, union } from '../looking-at/viewers/viewer.ts'
import { overlap } from './beside.ts'
import { isOwn, ownNow } from './own.ts'
import { onPageChange } from './page-changes.ts'

const BARS = '.md-editor-selection, [data-selection-action-bar]'

/**
 * Such a bar goes along with the text, so that is scrolled to where there is room for both. Once for each: the user may well scroll it back.
 * @returns what ends that.
 */
export function bringOutBars(): () => void {
  let last: Element | undefined
  let frame = 0
  const look = (bar: Element): void => {
    const [own, selection] = [ownNow()?.getBoundingClientRect(), getSelection()]
    if (own === undefined || selection === null || selection.rangeCount === 0 || !overlap(bar.getBoundingClientRect(), own)) return
    const { rect, scroller } = onScreen([selection.getRangeAt(0)])
    const both = (): DOMRect | undefined => {
      const at = rect()
      return at && union([at, bar.getBoundingClientRect()])
    }
    bringOut({ rect: both, scroller }, own)
  }
  const stop = onPageChange(() => {
    const bar = [...document.querySelectorAll(BARS)].find(bar => !isOwn(bar))
    if (bar === last) return
    last = bar
    cancelAnimationFrame(frame)
    // It is drawn first, and put in its place then.
    if (bar !== undefined) frame = requestAnimationFrame(() => { look(bar) })
  })
  return () => {
    stop()
    cancelAnimationFrame(frame)
  }
}
