/** dsh's viewer for plain text. All that is loaded of the file is on the page, line for line. */
import { linesOf } from './lines.ts'
import { before, onScreen, type Viewer } from './viewer.ts'

export const plainText: Viewer = {
  root: '[data-textpreview-plain]',
  read: (root, { range }) => {
    const lines = linesOf(before(range, root).toString(), range.toString())
    return lines && { ...lines, ...onScreen([range]) }
  },
}
