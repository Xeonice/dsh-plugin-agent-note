/** What is asked once is done once, also when it is asked with a double click. */

/**
 * For buttons that go away once they did their work, so that something else comes into their place: a tool that changes
 * the text, or the same button of the next comment. The second press of a double click is not meant for that one.
 */
export function dropRestOfClicks(): void {
  const drop = (event: MouseEvent): void => {
    if (event.detail <= 1) { window.removeEventListener('click', drop, true); return }
    event.preventDefault()
    event.stopPropagation()
  }
  window.addEventListener('click', drop, true)
}
