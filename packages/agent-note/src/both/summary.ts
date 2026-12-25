/** What a list shows of a note: its first line as the title, and the start of the rest. */
import { cut, linesOf, readLines } from '../../../md-comments/src/shared-with-plugins/both/lines.ts'

export { cut, linesOf } from '../../../md-comments/src/shared-with-plugins/both/lines.ts'

const SNIPPET_LENGTH = 120

export interface Summary {
  /** Empty for a note without text. */
  readonly title: string
  readonly snippet: string
}

export function summaryOf(markdown: string): Summary {
  let title: string | undefined
  let snippet = ''
  for (const line of readLines(markdown)) {
    if (title === undefined) title = line
    else snippet += `${snippet === '' ? '' : ' '}${line}`
    if (snippet.length >= SNIPPET_LENGTH) break
  }
  return { title: cut(title ?? '', SNIPPET_LENGTH), snippet: cut(snippet, SNIPPET_LENGTH) }
}

/** The text around the first place a note mentions `needle`, which is lower case. */
export function excerptOf(markdown: string, needle: string): string | undefined {
  // What only the Markdown says, such as the address of a link, counts as well.
  const line = linesOf(markdown).find(text => text.toLowerCase().includes(needle)) ?? markdown.split(/\r?\n/).find(text => text.toLowerCase().includes(needle))?.trim()
  if (line === undefined) return undefined
  const start = cut(line, Math.max(0, line.toLowerCase().indexOf(needle) - 20)).length
  return `${start > 0 ? '…' : ''}${cut(line.slice(start), SNIPPET_LENGTH)}`
}
