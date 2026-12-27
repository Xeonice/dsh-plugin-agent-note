/** Says which lines of a text something is, by what stands before it. */
import type { Piece } from '../piece.ts'

/**
 * @param before - all of the text up to there.
 * @returns undefined when there is nothing but space in it.
 */
export function linesOf(before: string, selected: string): Pick<Piece, 'text' | 'where'> | undefined {
  // Lines of which only the end or the break is selected, as happens with a triple click, are not meant.
  const blank = /^(?:[^\S\n]*\n)*/.exec(selected)![0]
  const text = selected.slice(blank.length).trimEnd()
  if (text === '') return undefined
  const from = breaksIn(before) + breaksIn(blank) + 1
  return { text, where: { kind: 'lines', from, to: from + breaksIn(text) } }
}

const breaksIn = (text: string): number => text.split('\n').length - 1
