/** Has something under the box scrolled to where the box is not over it. */

interface Edges { readonly top: number; readonly bottom: number }

/**
 * What of the scroller is free: above the box or below it, whichever is larger and can show what is to be seen as a whole.
 * @param at - where that is, before anything is scrolled. Undefined when it is not drawn.
 * @returns how much of the scroller is not to be used, from its upper and from its lower edge.
 */
export function freeOf(over: Edges, whole: Edges, at: Edges | undefined, { scrollTop, scrollHeight, clientHeight }: Pick<HTMLElement, 'scrollTop' | 'scrollHeight' | 'clientHeight'>): Edges {
  const sides = [{ from: whole.top, to: over.top }, { from: over.bottom, to: whole.bottom }].sort((one, other) => other.to - other.from - one.to + one.from)
  // The text goes no further than to its ends.
  const fits = ({ from, to }: { from: number; to: number }): boolean => {
    if (at === undefined) return true
    const wanted = (at.top + at.bottom - from - to) / 2
    const by = Math.min(Math.max(wanted, -scrollTop), scrollHeight - clientHeight - scrollTop)
    return at.top - by >= from && at.bottom - by <= to
  }
  const { from, to } = sides.find(fits) ?? sides[0]!
  return { top: from - whole.top, bottom: whole.bottom - to }
}

/** The message field of a box, for whoever wants the user to go on writing there. The field itself can be another one from time to time. */
export interface BoxField {
  readonly focus: () => void
  /** All of the box. */
  readonly box: HTMLElement
}

/**
 * @param field - that of the box. Null when there is no box.
 * @param scroller - what scrolls under it.
 * @param target - what is drawn of what the user wants to see.
 * @param scroll - brings that to the middle of what the scroller says is free, at once.
 */
export function clearOf(field: Pick<BoxField, 'box'> | null, scroller: HTMLElement | undefined, target: Element | undefined, scroll: () => void): void {
  if (field === null || scroller === undefined) { scroll(); return }
  const { top, bottom } = freeOf(field.box.getBoundingClientRect(), scroller.getBoundingClientRect(), target?.getBoundingClientRect(), scroller)
  // For this only: the user can still write on both sides of the box, and the text is not to go away from there.
  scroller.style.scrollPadding = `${top}px 0 ${bottom}px`
  scroll()
  scroller.style.scrollPadding = ''
}
