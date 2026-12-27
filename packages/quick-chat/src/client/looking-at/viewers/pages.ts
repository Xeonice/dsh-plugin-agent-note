/** dsh's viewer for what has pages: PDF, and documents and slides, which it makes PDFs of. The words lie over a picture of the page. */
import type { Piece } from '../piece.ts'
import { asWritten } from './characters.ts'
import { clip, onScreen, type Viewer } from './viewer.ts'

/** What of a selection is on one page. */
export interface OnPage {
  readonly page: number
  readonly text: string
}

/** @param text - all of it, with the breaks between the lines, which the pages do not have. */
export function pagesOf(parts: readonly OnPage[], text: string): Pick<Piece, 'text' | 'where'> | undefined {
  // Past the last word of a page, the pointer is on the next one.
  const pages = parts.filter(({ text }) => text.trim() !== '').map(({ page }) => page)
  return pages.length === 0 ? undefined : { text: asWritten(text).trim(), where: { kind: 'pages', from: Math.min(...pages), to: Math.max(...pages) } }
}

export const pages: Viewer = {
  root: '[data-pdf-preview]',
  read: (root, { range, text }) => {
    const parts = [...root.querySelectorAll<HTMLElement>('[data-pdf-page]')].filter(page => range.intersectsNode(page))
      .map(page => ({ page: Number(page.dataset.pdfPage), range: clip(range, page) }))
    const found = pagesOf(parts.map(({ page, range }) => ({ page, text: range.toString() })), text)
    return found && { ...found, ...onScreen(parts.map(({ range }) => range)) }
  },
}
