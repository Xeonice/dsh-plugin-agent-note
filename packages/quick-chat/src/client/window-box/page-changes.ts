/** Tells when dsh may show something else, as it says that of few things itself. */

/** What says of the right sidebar whether it is over the whole window, among other things, and which of its parts the user is in. */
const SIDEBAR = ['data-sidebar-right-panel', 'data-dockkit-pane-active']

/**
 * @param look - called before the next frame is drawn, and once for all that has changed by then: an agent that writes changes the page all the time.
 * @returns what ends that.
 */
export function onPageChange(look: () => void): () => void {
  let frame = 0
  const lookSoon = (): void => {
    frame ||= requestAnimationFrame(() => {
      frame = 0
      look()
    })
  }
  const page = new MutationObserver(lookSoon)
  page.observe(document.body, { childList: true, subtree: true, attributeFilter: SIDEBAR })
  addEventListener('resize', lookSoon)
  return () => {
    page.disconnect()
    cancelAnimationFrame(frame)
    removeEventListener('resize', lookSoon)
  }
}
