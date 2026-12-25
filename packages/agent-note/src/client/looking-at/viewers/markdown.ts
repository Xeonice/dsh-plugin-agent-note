/** dsh's own viewer for Markdown. The page has only what has become of the text, so the lines are found by the words. */
import type { Piece } from '../piece.ts'
import { linesInSource } from './lines-in-source.ts'
import { givenAround, isObject } from './react.ts'
import { onScreen, type Viewer } from './viewer.ts'

export interface Rendered {
  readonly text: string
  /** The last one before it, or the one it is in. */
  readonly heading: string | undefined
  /** The Markdown, when that is known. */
  readonly source: string | undefined
}

export function passageOf({ text, heading, source }: Rendered): Pick<Piece, 'text' | 'where'> | undefined {
  if (text.trim() === '') return undefined
  const lines = source === undefined ? undefined : linesInSource(source, text)
  if (lines !== undefined) return { text: text.trim(), where: { kind: 'lines', ...lines, isAbout: true } }
  return { text: text.trim(), ...heading ? { where: { kind: 'heading', heading } } : {} }
}

function headingAt(root: Element, range: Range): string | undefined {
  const above = [...root.querySelectorAll('h1, h2, h3, h4, h5, h6')].filter(heading => heading.contains(range.startContainer) || range.comparePoint(heading, 0) < 0)
  return above.at(-1)?.textContent?.trim()
}

/** What dsh has given the viewer to draw. */
function sourceOf(root: Element): string | undefined {
  for (const given of givenAround(root)) {
    const content = isObject(given) ? given['content'] : undefined
    if (isObject(content) && content['kind'] === 'text' && typeof content['text'] === 'string') return content['text']
  }
  return undefined
}

export const markdown: Viewer = {
  root: '[data-document-markdown]',
  read: (root, { range, text }) => {
    const passage = passageOf({ text, heading: headingAt(root, range), source: sourceOf(root) })
    return passage && { ...passage, ...onScreen([range]) }
  },
}
