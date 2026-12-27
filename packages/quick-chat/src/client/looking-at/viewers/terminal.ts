/** A terminal. It has a selection of its own, which it hands to whoever copies. */
import { inSight, isDrawn, union, type PaintedViewer } from './viewer.ts'

/** Copies without the clipboard. The event goes to the terminal alone, so nobody else takes it for the user's doing. */
function textIn(terminal: Element): string {
  const clipboardData = new DataTransfer()
  terminal.dispatchEvent(new ClipboardEvent('copy', { clipboardData, cancelable: true }))
  return clipboardData.getData('text/plain')
}

/** Without the lines at both ends that have nothing on them, and what fills up the others. */
export const outputOf = (selected: string): string => selected.replace(/[^\S\n]+$/gm, '').replace(/^\n+|\n+$/g, '')

export const terminal: PaintedViewer = {
  root: '[data-sidebar-terminal]',
  read: (root) => {
    const terminal = root.querySelector('.xterm')
    const text = terminal === null ? '' : outputOf(textIn(terminal))
    const lines = root.querySelector('.xterm-selection')
    if (text.trim() === '' || lines === null) return undefined
    const rect = (): DOMRect | undefined => {
      const drawn = isDrawn(root) ? [...lines.children].map(line => line.getBoundingClientRect()) : []
      return drawn.length === 0 ? undefined : inSight(union(drawn), root)
    }
    // It scrolls by itself, without an element that could be told to.
    return { text, rect, ranges: [], scroller: undefined, room: root }
  },
}
