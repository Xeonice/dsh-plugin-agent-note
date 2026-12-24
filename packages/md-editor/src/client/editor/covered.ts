/** What is laid over an end of the text says how much of it that takes, in the style of what scrolls. */
export function coveredIn(scroller: Element): { readonly top: number; readonly bottom: number } {
  const { scrollPaddingTop, scrollPaddingBottom } = getComputedStyle(scroller)
  return { top: Number.parseFloat(scrollPaddingTop) || 0, bottom: Number.parseFloat(scrollPaddingBottom) || 0 }
}
