/** dsh's viewer for spreadsheets. It paints the cells, so what is in them comes from what it was given to paint. */
import { givenAround, isObject } from './react.ts'
import { inSight, isDrawn, union, type PaintedViewer } from './viewer.ts'

type Rows = readonly unknown[]

/** What a cell shows. */
function shownIn(cell: unknown): string {
  if (!isObject(cell)) return ''
  const { m, v, ct } = cell
  // Text with more than one look is in parts.
  const parts = isObject(ct) && Array.isArray(ct['s']) ? ct['s'].map(part => isObject(part) ? part['v'] : '').join('') : undefined
  return String(m ?? v ?? parts ?? '')
}

/** A column by its letters, from 0. */
const columnOf = (letters: string): number => [...letters].reduce((column, letter) => column * 26 + letter.charCodeAt(0) - 64, 0) - 1

/** The cells of a range as `A2:C5`, a column apart by a tab, without the empty ones at the end of a line and the empty lines at the end. */
export function cellsIn(range: string, rows: Rows): string {
  const [from, to = from] = range.split(':').map(end => /^([A-Z]*)(\d*)$/.exec(end))
  if (!from || !to) return ''
  const [top, bottom] = [from[2] ? Number(from[2]) - 1 : 0, to[2] ? Number(to[2]) : rows.length]
  const [left, right] = [from[1] ? columnOf(from[1]) : 0, to[1] ? columnOf(to[1]) + 1 : undefined]
  return rows.slice(top, bottom)
    .map(row => Array.isArray(row) ? row.slice(left, right).map(cell => shownIn(cell).replace(/\s*\n\s*/g, ' ')).join('\t').trimEnd() : '')
    .join('\n').trimEnd()
}

/** The rows of the sheet with this name, among all that is known of the file. */
function rowsOf(root: Element, sheet: string): Rows | undefined {
  for (const given of givenAround(root)) {
    const { value } = isObject(given) ? given : {}
    const { context } = isObject(value) ? value : {}
    const { luckysheetfile } = isObject(context) ? context : {}
    if (!Array.isArray(luckysheetfile)) continue
    const found: unknown = luckysheetfile.find(one => isObject(one) && one['name'] === sheet)
    return isObject(found) && Array.isArray(found['data']) ? found['data'] : undefined
  }
  return undefined
}

const textOf = (root: Element, selector: string): string => root.querySelector(selector)?.textContent.trim() ?? ''

export const sheet: PaintedViewer = {
  // One cell is always selected, so the user has to have been where that is done.
  root: '[data-excel-preview] :is(.fortune-cell-area, .fortune-col-header, .fortune-row-header)',
  read: (part) => {
    const root = part.closest('[data-excel-preview]')!
    const [sheet, range] = [textOf(root, '.luckysheet-sheets-item-active .luckysheet-sheets-item-name'), textOf(root, '.fortune-name-box')]
    const [cells, container] = [root.querySelector('.fortune-cell-area'), root.querySelector('.fortune-container')]
    if (sheet === '' || range === '' || cells === null || container === null) return undefined
    const rows = rowsOf(container, sheet)
    // The line above the cells has at least the first one.
    const text = rows === undefined ? textOf(root, '.fortune-fx-input') : cellsIn(range, rows)
    if (text.trim() === '') return undefined
    const rect = (): DOMRect | undefined => {
      const drawn = isDrawn(root) ? [...root.querySelectorAll('.luckysheet-cell-selected')].map(box => box.getBoundingClientRect()) : []
      return drawn.length === 0 ? undefined : inSight(union(drawn), cells)
    }
    return { text, where: { kind: 'cells', sheet, range }, rect, ranges: [], scroller: root.querySelector<HTMLElement>('.luckysheet-scrollbar-y') ?? undefined }
  },
}
