/**
 * Text rules that keep a note's Markdown the way its author wrote it. Plain text in, plain text out.
 */

import { colorsOf, tagsOf } from './colors.ts'

/** YAML frontmatter as dsh's own document preview recognizes it, with the blank lines after it. */
const FRONTMATTER = /^---[ \t]*\n(?:[\s\S]*?\n)??(?:---|\.\.\.)[ \t]*(?:\n(?:[ \t]*\n)*|$)/

/** The frontmatter a text starts with, or an empty string. */
export function frontmatterOf(text: string): string {
  return FRONTMATTER.exec(text)?.[0] ?? ''
}

/**
 * An edited block comes back from the editor rewritten as a whole: a table loses its padding, `*` lists use
 * `-`, `1 * 2` becomes `1 \* 2`. Give every line that only changed its form the form it had in `source`, and
 * drop escapes the text does not need.
 *
 * Lines are paired by {@link gist}, which is a guess, so a result counts only when `same` finds that it reads
 * as the same document as `saved`.
 */
export function keepLines(source: string, saved: string, same: (candidate: string) => boolean): string {
  const old = source.split('\n')
  const now = saved.split('\n')
  // Quadratic below; a rewrite this large stays as the editor wrote it.
  if (old.length * now.length > 4_000_000) return saved

  const original = longestCommon(old.map(gist), now.map(gist))
  const written = new Set(old)
  const restore = numbersRepeat(old) ? (line: string) => line : withNumberOf
  const kept = now.map((line, at) => {
    if (written.has(line)) return line
    const from = original[at]
    return from === undefined ? withMarkerOf(old, withIndentOf(now, old, original, at, unescape(line))) : withBreakOf(restore(old[from]!, line), line)
  })
  const finish = (lines: readonly string[]): string => {
    const spaced = withGapsOf(old, original, lines).join('\n')
    return same(spaced) ? spaced : lines.join('\n')
  }
  if (same(kept.join('\n'))) return finish(kept)

  // One line that reads differently must not cost the others. Try each run of lines on its own, up to a point.
  let result = now
  for (let from = 0, tries = 0; from < now.length && tries < 8; from += 1) {
    if (kept[from] === now[from]) continue
    let to = from
    while (to < now.length && kept[to] !== now[to]) to += 1
    const candidate = [...result.slice(0, from), ...kept.slice(from, to), ...result.slice(to)]
    if (same(candidate.join('\n'))) result = candidate
    tries += 1
    from = to
  }
  return finish(result)
}

/** A line that keeps its old form may have got a line break behind it. */
function withBreakOf(line: string, now: string): string {
  return / {2}$/.test(now) && /\S/.test(line) && !/(?: {2}|\\)$/.test(line) ? `${line.trimEnd()}  ` : line
}

/** Undo the escapes the editor adds to every special character, needed or not. */
function unescape(line: string): string {
  return line
    .replace(/\\([\\`*_[\]~>#+.)-])/g, '$1')
    .replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')
}

/** What a line says, without how it is written: spacing, escapes, markers, fences and rules. */
function gist(line: string): string {
  // A fence keeps only its language: the editor drops the rest of an info string such as `js title="a.js"`.
  const fence = /^((?:[ \t>]|[-*+][ \t]|\d+[.)][ \t])*)(?:```+|~~~+)[ \t]*([^\s`]*)[^`]*$/.exec(line)
  if (fence !== null) return `${fence[1]!.replace(/\s+/g, '')}\`\`\`${fence[2]}`
  const text = line
    // `<font color="red">` and `style="color: red;"` say what the editor writes in one way.
    .replace(/<(\/?)(?:span|mark|font)\b[^<>]*>/gi, (tag, closing: string) => closing ? '' : tagsOf(colorsOf(tag) ?? {}).open || tag)
    .replace(/^([\s>]*)[*+](?=\s)/, '$1-').replace(/^([\s>]*)\d+[.)](?=\s)/, '$11.').replace('[X]', '[x]').replace(/\s+/g, '')
  if (/^([-*_])\1\1+$/.test(text)) return '---'
  if (/^[|:-]*-[|:-]*$/.test(text)) return text.replace(/-+/g, '-').replace(/^\||\|$/g, '')
  return unescape(text.replace(/\\$/, ''))
    .replace(/\[([^\]]+)\]\((?:mailto:|http:\/\/)?\1\)/g, '$1')
    .replace(/<(https?:[^<>]*|[^\s<>@]+@[^\s<>]+)>/g, '$1')
    // Of signs and tags that open at one place, any can be the outer one.
    .replace(/(?:<(?:mark|span)[^<>]*>|[*_~[]){2,}/g, (signs) => {
      const tags = signs.match(/<[^>]*>/g) ?? []
      return tags.sort().join('') + signs.replace(/<[^>]*>/g, '')
    })
    .replace(/\[(\*+|~~)([^[\]]*)\1\](\([^()]*\))/g, '$1[$2]$3$1')
    .replaceAll('__', '**')
    .replace(/(?<![A-Za-z0-9_])_(?=[^_\s])|(?<=[^_\s])_(?![A-Za-z0-9_])/g, '*')
    .replace(/[*~]{3,}/g, signs => [...signs].sort().join(''))
    .replace(/^#+|=+$/g, '')
    .replace(/^\||\|$/g, '')
}

/** Longest common subsequence: for each item of `now`, the index in `old` of the item it is, if any. */
export function longestCommon(old: readonly string[], now: readonly string[]): (number | undefined)[] {
  const width = now.length + 1
  const best = new Uint32Array((old.length + 1) * width)
  for (let i = old.length - 1; i >= 0; i -= 1) {
    for (let j = now.length - 1; j >= 0; j -= 1) {
      best[i * width + j] = old[i] === now[j]
        ? best[(i + 1) * width + j + 1]! + 1
        : Math.max(best[(i + 1) * width + j]!, best[i * width + j + 1]!)
    }
  }
  const pairs: (number | undefined)[] = now.map(() => undefined)
  for (let i = 0, j = 0; i < old.length && j < now.length;) {
    if (old[i] === now[j]) pairs[j++] = i++
    else if (best[(i + 1) * width + j]! >= best[i * width + j + 1]!) i += 1
    else j += 1
  }
  return pairs
}

/**
 * Indent a new line the way the list already does. A further line of an item goes by where the text of that item
 * starts, and an item by its nearest neighbour of the same depth, because lists often indent the two differently.
 */
function withIndentOf(now: readonly string[], old: readonly string[], original: readonly (number | undefined)[], at: number, line: string): string {
  const indent = INDENT.exec(line)![0]
  if (indent === '' || line === indent) return line
  const isItem = ITEM.test(line)
  for (let near = at - 1; near >= 0 && !isItem; near -= 1) {
    const [from, start] = [original[near], ITEM_START.exec(now[near]!)?.[0].length]
    if (from !== undefined && start === indent.length) return ' '.repeat(ITEM_START.exec(old[from]!)?.[0].length ?? start) + line.slice(start)
    if (start !== undefined && start <= indent.length) break
  }
  for (const isLike of [(near: string) => ITEM.test(near) === isItem, () => true]) {
    for (let distance = 1; distance < now.length; distance += 1) {
      for (const near of [at - distance, at + distance]) {
        const from = original[near]
        if (from !== undefined && isLike(now[near]!) && /\S/.test(now[near]!) && INDENT.exec(now[near]!)![0] === indent) return INDENT.exec(old[from]!)![0] + line.slice(indent.length)
      }
    }
  }
  return line
}
const INDENT = /^[ \t]*/
const ITEM_START = /^[ \t]*(?:[-*+]|\d+[.)])[ \t]+/

const BLANK = /^[\s>]*$/

/** The editor closes up lists whose items have blank lines between them. Put those back, for new items too. */
function withGapsOf(old: readonly string[], original: readonly (number | undefined)[], lines: readonly string[]): string[] {
  /** The blank lines of `old` that end before `end`, unless the text starts with them. */
  const gapEndingAt = (end: number): readonly string[] => {
    let start = end
    while (start > 0 && BLANK.test(old[start - 1]!)) start -= 1
    return start === 0 ? [] : old.slice(start, end)
  }
  const gaps: (readonly string[])[] = []
  for (const [at, line] of lines.entries()) {
    const [from, before] = [original[at], original[at - 1]]
    let gap: readonly string[] = []
    if (from !== undefined) gap = gapEndingAt(from)
    else if (before !== undefined && before + 1 < old.length) {
      const next = old.findIndex((text, index) => index > before && !BLANK.test(text))
      gap = next === -1 ? [] : gapEndingAt(next)
    }
    if (from === undefined && gap.length === 0 && ITEM.test(line)) {
      // A new last item goes by the one before it.
      const sibling = lines.findLastIndex((text, index) => index < at && ITEM.exec(text)?.[1] === ITEM.exec(line)![1])
      gap = gaps[sibling] ?? []
    }
    gaps.push(at === 0 || BLANK.test(line) || BLANK.test(lines[at - 1]!) ? [] : gap)
  }
  return lines.flatMap((line, at) => [...gaps[at]!, line])
}
const ITEM = /^([\s>]*)(?:[-*+]|\d+[.)])\s/

const NUMBER = /^([\s>]*)(\d+)(?=[.)]\s)/

/** `1. 1. 1.` is as common as `1. 2. 3.`. */
function numbersRepeat(lines: readonly string[]): boolean {
  const numbers = lines.flatMap(line => NUMBER.exec(line)?.[2] ?? [])
  return numbers.length > 1 && numbers.every(number => number === numbers[0])
}

/** Inserting a step moves the ones after it on, and the file has to say the numbers that are on screen. */
function withNumberOf(line: string, now: string): string {
  const number = NUMBER.exec(now)?.[2]
  return number === undefined ? line : line.replace(NUMBER, (_, before: string) => before + number)
}

/** Start a new list item the way the list already does; a different marker would start another list. */
function withMarkerOf(old: readonly string[], line: string): string {
  const bullet = old.map(text => /^\s*([*+])\s/.exec(text)?.[1]).find(Boolean)
  if (bullet !== undefined) return line.replace(/^(\s*)-(?=\s)/, `$1${bullet}`)
  const first = old.map(text => /^\s*(\d+)([.)])\s/.exec(text)).find(Boolean)
  if (first == null) return line
  const [, number, delimiter] = first
  return line.replace(/^(\s*)(\d+)[.)](?=\s)/, (_, indent: string, own: string) => `${indent}${numbersRepeat(old) ? number : own}${delimiter}`)
}
