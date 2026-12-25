/** dsh's viewer for code. All that is loaded of the file is on the page, line for line. The numbers beside it are drawn by the stylesheet. */
import { linesOf } from './lines.ts'
import { before, clip, onScreen, type Viewer } from './viewer.ts'

export const code: Viewer = {
  root: '[data-code-preview]',
  read: (root, { range }) => {
    // Above it stands which language it is in.
    const text = root.querySelector('[data-code-block-content] pre')
    if (text === null || !range.intersectsNode(text)) return undefined
    const part = clip(range, text)
    const lines = linesOf(before(part, text).toString(), part.toString())
    return lines && { ...lines, ...onScreen([part]) }
  },
}
