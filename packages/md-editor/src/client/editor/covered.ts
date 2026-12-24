/** What is laid over the lower end of the text says how much of it that takes, in the style of what scrolls. */
export const coveredIn = (scroller: Element): number => Number.parseFloat(getComputedStyle(scroller).scrollPaddingBottom) || 0
