/** What the page has of this box right now. */

const OWN = '.quick-chat-window :is(.quick-chat-box, .quick-chat-round)'

/** The box, or the round button in its place. Undefined where neither is. */
export const ownNow = (): HTMLElement | undefined => document.querySelector<HTMLElement>(OWN) ?? undefined

export const isOwn = (element: Element): boolean => element.closest(OWN) !== null
