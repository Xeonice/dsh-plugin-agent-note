/** Markdown as a reader sees it, line by line, and texts cut to a length. */

/** The start of a text, without half a sign at its end: an emoji takes two places, and a model refuses one of them alone. */
export function cut(text: string, length: number): string {
  return /^[\uDC00-\uDFFF]/.test(text.slice(length, length + 1)) && /[\uD800-\uDBFF]$/.test(text.slice(0, length)) ? text.slice(0, length - 1) : text.slice(0, length)
}

/** The lines as a reader sees them, without Markdown's marks and without lines that are only marks. */
export function linesOf(markdown: string): string[] {
  return [...readLines(markdown)]
}

/** A link or a picture, with an address that can have brackets of its own. */
const LINK = /!?\[([^\][]*)\](?:\((?:[^()]|\([^()]*\))*\)|\[[^\][]*\])/g
/** What is there between two marks: up to the next one, except for those inside a word. */
const BETWEEN = (mark: string): string => `(?=\\S)((?:[^${mark}]|(?<=[\\p{L}\\p{N}])[${mark}](?=[\\p{L}\\p{N}]))+)(?<=\\S)`
const EMPHASIS = ['*', '_'].map(mark => new RegExp(`(?<![\\p{L}\\p{N}])[${mark}]${BETWEEN(mark)}[${mark}](?![\\p{L}\\p{N}])`, 'gu'))

/** Line by line, as most only need the first ones. Every step takes a line once: one can have all of a file's 1 MB. */
export function* readLines(markdown: string): Generator<string> {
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
