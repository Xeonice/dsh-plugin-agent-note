/** How Markdown writes a block of code, and where it says which language that is. Plain text in, plain text out. */

/** The start of fenced code: its indentation, the fence, the space behind it and the info string. */
const OPENING = /^( {0,3})(`{3,}(?=[^`\n]*(?:\n|$))|~{3,})([ \t]*)([^\n]*)(?:\n|$)/

export interface Fenced {
  readonly raw: string
  /** Where the block starts, up to the info string. */
  readonly opening: string
  /** All of the info string, such as `js title="a.js"`, as it is written. */
  readonly info: string
  readonly code: string
  /** The fence that has to follow where the text goes on, if the author left it out. */
  readonly missing: string
}

/**
 * The fenced code a text starts with, as CommonMark has it. `marked` ends it at a line such as "```~~", but not where
 * a tab follows the fence, and keeps the indentation of a `~~~` block in the code.
 */
export function fencedAt(source: string): Fenced | undefined {
  const open = OPENING.exec(source)
  if (open === null) return undefined
  const [line, indent, fence, space, info] = open as unknown as [string, string, string, string, string]
  const rest = source.slice(line.length)
  const close = new RegExp(`(?<![^\\n]) {0,3}${fence}${fence[0]}*[ \\t]*(?![^\\n])`).exec(rest)
  const code = rest.slice(0, close?.index).replace(/\n$/, '')
  return {
    raw: close === null ? source : source.slice(0, line.length + close.index + close[0].length),
    opening: indent + fence + (info === '' ? '' : space),
    info: info.trimEnd(),
    code: indent === '' ? code : code.replace(new RegExp(`(?<![^\\n]) {1,${indent.length}}`, 'g'), ''),
    missing: close === null ? indent + fence : '',
  }
}

/** The indentation that is all some code starts with. */
export const indentationOf = (source: string): string => /^(?: {4}| {0,3}\t)/.exec(source)?.[0] ?? ''

/** Indented code without it. `marked` takes the spaces of "  \t" for all of the indentation. */
export const withoutIndentation = (source: string): string => source.replace(/(?<![^\n])(?: {0,3}\t| {1,4})/g, '').replace(/\n+$/, '')

/** From the characters that stand for nothing in any text. */
export const HIDDEN_TAB = '\uFDD0'

/** The text with the tabs in fenced code out of sight of `marked`, which makes spaces of all tabs in a list. */
export function withHiddenTabs(text: string): string {
  if (!text.includes('\t') || text.includes(HIDDEN_TAB)) return text
  const lines = text.split('\n')
  for (let at = 0; at < lines.length; at += 1) {
    const [, before, fence] = /^((?:[\s>]|[-*+]\s|\d+[.)]\s)*)(`{3,}(?!.*`)|~{3,})/.exec(lines[at]!) ?? []
    if (fence === undefined) continue
    const closing = new RegExp(`^[\\s>]*${fence}${fence[0]}*[ \\t]*$`)
    let end = at + 1
    while (end < lines.length && !closing.test(lines[end]!)) end += 1
    if (end === lines.length) continue
    const width = columnsOf(before!)
    // The tabs that stand for the indentation of the list are no part of the code.
    for (at += 1; at < end; at += 1) lines[at] = lines[at]!.replace(/\t/g, (tab, from: number, line: string) => columnsOf(line.slice(0, from)) < width ? tab : HIDDEN_TAB)
  }
  return lines.join('\n')
}

export const columnsOf = (text: string): number => [...text].reduce((width, sign) => sign === '\t' ? width + 4 - width % 4 : width + 1, 0)

/**
 * Code as Markdown, in the form it had.
 * @param opening what the block starts with: a fence with the space around it, or an indentation.
 * @param indents whether code can go without a fence here, as below a blank line and outside of lists.
 */
export function codeAsMarkdown(code: string, info: string, opening: string, indents: boolean): string {
  const lines = code === '' ? [] : code.split('\n')
  const within = (indent: string): string[] => lines.map(line => line === '' ? '' : indent + line)
  info = info.replace(/\s*\n\s*/g, ' ').trim()
  const isFenced = /[`~]/.test(opening)
  // Indented code has no place for a language, and blank lines around it are not part of it.
  if (!isFenced && indents && info === '' && /\S/.test(lines[0] ?? '') && /\S/.test(lines.at(-1)!)) return within(opening).join('\n')

  const [, indent, given, space] = /^( *)(`+|~+)([ \t]*)$/.exec(isFenced ? opening : '```') as unknown as [string, string, string, string]
  // Below "```" a "`" in the info string makes it a line of text.
  const sign = info.includes('`') ? '~' : given[0]!
  const closes = Math.max(...lines.map(line => new RegExp(`^ {0,3}(${sign}+)[ \\t]*$`).exec(line)?.[1]!.length ?? 0), 0)
  const fence = indent + sign.repeat(Math.max(given.length, closes + 1))
  return [fence + (info.startsWith(sign) ? space || ' ' : info && space) + info, ...within(indent), fence].join('\n')
}

/**
 * The language in an info string: its first word, also in the forms `{.python .numberLines}`, `{r, echo=FALSE}`,
 * `rust,no_run`, `js{1,3}` and `js:a.js` of other tools. A first word like `title="a.js"` or `{1,3}` is none.
 */
const LANGUAGE = /^(\{[ \t]*\.?(?=[A-Za-z])|)((?![^\s{]*=)[^\s,:{}]*|)/

const partsOf = (info: string): { before: string; language: string; after: string } => {
  const [all, before, language] = LANGUAGE.exec(info) as unknown as [string, string, string]
  return language === '' ? { before: '', language, after: info } : { before, language, after: info.slice(all.length) }
}

/** The language as the file names it, or an empty string. Names mean the same in upper and lower case. */
export const languageOf = (info: string): string => partsOf(info).language.replace(/\\([!-/:-@[-`{-~])/g, '$1')

/** The info string with another language, or with none, and with all else it says. */
export function withLanguage(info: string, language: string): string {
  const { before, language: was, after } = partsOf(info)
  const word = language.trim().replace(/\s+/g, '-')
  if (word === '') {
    if (was === '' || !/[^\s{}]/.test(after)) return was === '' ? info : ''
    // Without a word in its place, what is left would be read as the language.
    return `${before}text${after}`
  }
  return was === '' && after !== '' ? `${word} ${after}` : before + word + after
}
