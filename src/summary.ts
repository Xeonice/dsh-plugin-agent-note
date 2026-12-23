/** What a list shows of a note: its first line as the title, and the start of the rest. */

const SNIPPET_LENGTH = 120

export interface Summary {
  /** Empty for a note without text. */
  readonly title: string
  readonly snippet: string
}

export function summaryOf(markdown: string): Summary {
  const [title = '', ...rest] = linesOf(markdown)
  return { title: title.slice(0, SNIPPET_LENGTH), snippet: rest.join(' ').slice(0, SNIPPET_LENGTH) }
}

/** The text around the first place a note mentions `needle`, which is lower case. */
export function excerptOf(markdown: string, needle: string): string | undefined {
  const line = linesOf(markdown).find(text => text.toLowerCase().includes(needle))
  if (line === undefined) return undefined
  const start = Math.max(0, line.toLowerCase().indexOf(needle) - 20)
  return `${start > 0 ? '…' : ''}${line.slice(start, start + SNIPPET_LENGTH)}`
}

/** The note's lines as a reader sees them, without Markdown's marks and without lines that are only marks. */
function linesOf(markdown: string): string[] {
  return markdown
    .replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?=\r?\n|$)/, '')
    .split(/\r?\n/)
    .filter(line => !/^\s*(?:(?:(?:>|[-*+]|\d{1,9}[.)])\s*)*(?:```|~~~)|[-*_=](?:\s*[-*_=])*\s*$|\|?[\s:|-]+\|[\s:|-]*$|<!--.*-->\s*$)/.test(line))
    .map(line => line
      // Escaped signs are text, so they sit out the next steps in a private range.
      .replace(/\\([!-/:-@[-`{-~])/g, (_, sign: string) => String.fromCharCode(0xE000 + sign.charCodeAt(0)))
      .replace(/^\s*(?:(?:>|#{1,6}|[-*+]|\d{1,9}[.)])(?:\s+|$))+/, '')
      .replace(/^\[[ xX]\]\s+/, '')
      .replace(/\[\^[^\]]+\]/g, '')
      .replace(/!?\[([^\]]*)\](?:\([^)]*\)|\[[^\]]*\])/g, '$1')
      .replace(/<(https?:\/\/[^>\s]+)>/g, '$1')
      .replace(/<\/?[a-z][^>]*>/gi, '')
      .replace(/(\*\*|__|~~|`)(?=\S)(.+?)(?<=\S)\1/g, '$2')
      .replace(/(?<![\p{L}\p{N}])([*_])(?=\S)(.+?)(?<=\S)\1(?![\p{L}\p{N}])/gu, '$2')
      .replace(/\s*\|\s*/g, ' ')
      .replace(/[\uE000-\uE07F]/g, sign => String.fromCharCode(sign.charCodeAt(0) - 0xE000))
      .trim())
    .filter(line => line !== '')
}
