/** What is the same in all viewers: how much of a selection is in there, and where that is on the screen. */
import type { Selected, Where } from '../piece.ts'

/** What the user has selected of the words in a viewer. */
export interface Chosen {
  readonly range: Range
  readonly text: string
}

/** What a viewer makes of that. */
export interface Found extends Pick<Selected, 'rect' | 'ranges' | 'scroller' | 'room'> {
  readonly text: string
  readonly where?: Where | undefined
  /** The file it is from, as the viewer has it, when that is not the one the tab is of. */
  readonly file?: string
}

/** Each knows one part of dsh by how that marks it. One that finds something else there says nothing. */
export interface Viewer {
  /** The element of the viewer. */
  readonly root: string
  readonly read: (root: HTMLElement, chosen: Chosen) => Found | undefined
}

/** One that paints its words, so the browser knows of no selection. */
export interface PaintedViewer {
  readonly root: string
  readonly read: (root: HTMLElement) => Found | undefined
}

/** The part of a range that is in an element. Its ends stay where they are when they already are in there. */
export function clip(range: Range, element: Element): Range {
  const part = range.cloneRange()
  if (!element.contains(range.startContainer)) part.setStart(element, 0)
  if (!element.contains(range.endContainer)) part.setEnd(element, element.childNodes.length)
  return part
}

/** From the beginning of an element to that of a range in it. */
export function before(range: Range, element: Element): Range {
  const part = document.createRange()
  part.setStart(element, 0)
  part.setEnd(range.startContainer, range.startOffset)
  return part
}

/** What of the selection is in the element it began in. It goes on past that when the pointer is let go of elsewhere, and with a triple click on the last line. */
export function chosenIn(selection: Selection, element: Element): Chosen {
  const range = selection.getRangeAt(0)
  const part = clip(range, element)
  const isAll = element.contains(range.startContainer) && element.contains(range.endContainer)
  return { range: part, text: isAll ? selection.toString() : wordsOf(part) }
}

/** The words of a range, each block of them on a line of its own. The browser says that of a selection only as a whole. */
function wordsOf(range: Range): string {
  const top = range.commonAncestorContainer
  if (top instanceof Text) return range.toString()
  const walker = document.createTreeWalker(top, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, node => range.intersectsNode(node) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT)
  let words = ''
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (node instanceof Text) words += node.data.slice(node === range.startContainer ? range.startOffset : 0, node === range.endContainer ? range.endOffset : undefined)
    else if (node instanceof Element && breaks(node) && !words.endsWith('\n')) words += '\n'
  }
  return words
}

function breaks(element: Element): boolean {
  if (element.tagName === 'BR') return true
  const { display, position } = getComputedStyle(element)
  // The words of a PDF are blocks to the browser, as each has its place on the page.
  return display !== 'contents' && !display.startsWith('inline') && position !== 'absolute'
}

/** What an element scrolls up and down in. */
export function scrollerOf(element: Element | null): HTMLElement | undefined {
  for (let at = element; at !== null; at = at.parentElement) {
    if (at instanceof HTMLElement && at.scrollHeight > at.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(at).overflowY)) return at
  }
  return undefined
}

/** Where what scrolls in something shows. dsh has its message field over the end of a conversation. */
export function openingOf(scroller: Element): Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'> {
  const { left, right, top, bottom } = scroller.getBoundingClientRect()
  const field = scroller.querySelector(':scope > [data-composer-seat]')
  return { left, right, top, bottom: field === null ? bottom : Math.min(bottom, field.getBoundingClientRect().top) }
}

/** What is to be seen of something, given what it scrolls in. */
export function inSight(at: DOMRect, scroller: Element | undefined): DOMRect | undefined {
  const by = scroller === undefined ? new DOMRect(0, 0, innerWidth, innerHeight) : openingOf(scroller)
  const [left, top] = [Math.max(at.left, by.left, 0), Math.max(at.top, by.top, 0)]
  const [right, bottom] = [Math.min(at.right, by.right, innerWidth), Math.min(at.bottom, by.bottom, innerHeight)]
  return right > left && bottom > top ? new DOMRect(left, top, right - left, bottom - top) : undefined
}

/** Whether an element is drawn at all. Tabs behind others may stay on the page. */
export const isDrawn = (element: Element): boolean => element.isConnected && element.checkVisibility({ visibilityProperty: true }) && element.closest('[inert]') === null

/** What there is to know of ranges on the screen. */
export function onScreen(ranges: readonly Range[]): Pick<Found, 'rect' | 'ranges' | 'scroller'> {
  const scroller = scrollerOf(ranges[0]?.startContainer.parentElement ?? null)
  const rect = (): DOMRect | undefined => {
    const drawn = ranges.filter(range => !range.collapsed && range.startContainer.parentElement !== null && isDrawn(range.startContainer.parentElement)).map(range => range.getBoundingClientRect())
    return drawn.length === 0 ? undefined : inSight(union(drawn), scroller)
  }
  return { rect, ranges, scroller }
}

export function union(rects: readonly DOMRect[]): DOMRect {
  const [left, top] = [Math.min(...rects.map(({ left }) => left)), Math.min(...rects.map(({ top }) => top))]
  return new DOMRect(left, top, Math.max(...rects.map(({ right }) => right)) - left, Math.max(...rects.map(({ bottom }) => bottom)) - top)
}
