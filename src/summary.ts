/** What a list shows of a note: its first line as the title, and the start of the rest. */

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

/** The start of a text, without half a sign at its end: an emoji takes two places, and a model refuses one of them alone. */
export function cut(text: string, length: number): string {
  return /^[\uDC00-\uDFFF]/.test(text.slice(length, length + 1)) && /[\uD800-\uDBFF]$/.test(text.slice(0, length)) ? text.slice(0, length - 1) : text.slice(0, length)
}

/** The note's lines as a reader sees them, without Markdown's marks and without lines that are only marks. */
export function linesOf(markdown: string): string[] {
  return [...readLines(markdown)]
}

/** A link or a picture, with an address that can have brackets of its own. */
const LINK = /!?\[([^\][]*)\](?:\((?:[^()]|\([^()]*\))*\)|\[[^\][]*\])/g
/** What is there between two marks: up to the next one, except for those inside a word. */
const BETWEEN = (mark: string): string => `(?=\\S)((?:[^${mark}]|(?<=[\\p{L}\\p{N}])[${mark}](?=[\\p{L}\\p{N}]))+)(?<=\\S)`
const EMPHASIS = ['*', '_'].map(mark => new RegExp(`(?<![\\p{L}\\p{N}])[${mark}]${BETWEEN(mark)}[${mark}](?![\\p{L}\\p{N}])`, 'gu'))

/** Line by line, as most only need the first ones. Every step takes a line once: one can have all of a note's 1 MB. */
function* readLines(markdown: string): Generator<string> {
  for (const line of markdown.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?=\r?\n|$)/, '').split(/\r?\n/)) {
    if (/^\s*(?:(?:(?:>|[-*+]|\d{1,9}[.)])\s*)*(?:```|~~~)|[-*_=](?:\s*[-*_=])*\s*$|\|?[\s:|-]+\|[\s:|-]*$|<!--.*-->\s*$)/.test(line)) continue
    const text = EMPHASIS.reduce((text, emphasis) => text.replace(emphasis, '$1'), line
      // Escaped signs are text, so they sit out the next steps in a private range.
      .replace(/\\([!-/:-@[-`{-~])/g, (_, sign: string) => String.fromCharCode(0xE000 + sign.charCodeAt(0)))
      .replace(/^\s*(?:(?:>|#{1,6}|[-*+]|\d{1,9}[.)])(?:\s+|$))+/, '')
      .replace(/^\[[ xX]\]\s+/, '')
      .replace(/\[\^[^\][]+\]/g, '')
      .replace(LINK, '$1')
      // One around a picture.
      .replace(LINK, '$1')
      .replace(/<(https?:\/\/[^<>\s]+)>/g, '$1')
      .replace(/<\/?[a-z][^<>]*>/gi, '')
      .replace(/(\*\*|__|~~|`)(?=\S)((?:(?!\1)[^])+)(?<=\S)\1/g, '$2'))
      .replace(/\s*\|\s*/g, ' ')
      .replace(/[\uE000-\uE07F]/g, sign => String.fromCharCode(sign.charCodeAt(0) - 0xE000))
      .trim()
    if (text !== '') yield text
  }
}
