/** What an agent has changed in a file: one version under the other, or beside it. */
import type { Piece } from '../piece.ts'
import { clip, onScreen, type Viewer } from './viewer.ts'

/** What of a line is selected. */
export interface DiffLine {
  readonly sign: '+' | '-' | ' '
  /** Its number in the file as it was before. */
  readonly old: number | undefined
  /** Its number in the file as it is now. Undefined as well where the side with that is not selected. */
  readonly new: number | undefined
  readonly text: string
}

export function changeOf(selected: readonly DiffLine[]): Pick<Piece, 'text' | 'where'> | undefined {
  const isFilled = ({ text }: DiffLine): boolean => text.trim() !== ''
  const lines = selected.slice(selected.findIndex(isFilled), selected.findLastIndex(isFilled) + 1)
  if (lines.length === 0) return undefined
  // Nobody would find these in the file, so it has to show that they are gone.
  const isSigned = lines.some(({ sign }) => sign === '-')
  const text = lines.map(({ sign, text }) => isSigned ? `${sign} ${text}`.trimEnd() : text).join('\n')
  const now = lines.flatMap(line => line.new ?? [])
  const numbers = now.length > 0 ? now : lines.flatMap(({ old }) => old ?? [])
  if (numbers.length === 0) return { text }
  return { text, where: { kind: 'lines', from: Math.min(...numbers), to: Math.max(...numbers), ...now.length > 0 ? {} : { isAbout: true } } }
}

/** One line of one version: its numbers, and its text at the end. Side by side in one row there are two of these. */
function lineIn(cell: Element, side: string | undefined, isChanged: boolean, range: Range): DiffLine | undefined {
  const text = cell.lastElementChild
  if (text === null || !range.intersectsNode(text)) return undefined
  const [first, second] = [...cell.children].map(({ textContent }) => /^\d+$/.test(textContent) ? Number(textContent) : undefined)
  const old = side === 'right' ? undefined : first
  const now = side === 'right' ? first : side === 'left' ? undefined : second
  // Beside a line that has no other, there is an empty place.
  if (old === undefined && now === undefined) return undefined
  return { sign: !isChanged ? ' ' : now === undefined ? '-' : old === undefined ? '+' : ' ', old, new: now, text: clip(range, text).toString() }
}

function linesIn(row: HTMLElement, range: Range): readonly DiffLine[] {
  const isChanged = row.dataset.diffLine !== 'context'
  const side = row.closest<HTMLElement>('[data-diff-side]')?.dataset.diffSide
  const isPair = (row.firstElementChild?.childElementCount ?? 0) > 0
  const cells = isPair ? [...row.children] : [row]
  const pair = cells.flatMap((cell, index) => lineIn(cell, isPair ? index === 0 ? 'left' : 'right' : side, isChanged, range) ?? [])
  // What has not changed is there twice.
  return isChanged ? pair : pair.slice(-1)
}

export const diff: Viewer = {
  root: '[data-changes-review]',
  read: (root, { range }) => {
    const rows = [...root.querySelectorAll<HTMLElement>('[data-diff-line]')].filter(row => range.intersectsNode(row))
    const change = changeOf(rows.flatMap(row => linesIn(row, range)))
    const file = root.querySelector<HTMLElement>('[data-review-file]')?.dataset.reviewFile
    return change && { ...change, ...onScreen([range]), ...file === undefined ? {} : { file } }
  },
}
