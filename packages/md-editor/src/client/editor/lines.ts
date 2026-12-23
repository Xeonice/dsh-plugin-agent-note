/**
 * Text rules that keep a document's Markdown the way its author wrote it. Plain text in, plain text out.
 */

import { colorsOf, tagsOf } from './colors.ts'
import { columnsOf } from './fences.ts'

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
  const fences = fencesOf(now)
  const kept: string[] = []
  now.forEach((line, at) => {
    const from = original[at]
    const was = from === undefined ? undefined : old[from]!
    const fence = fences[at]
    // Where the fence is new, the block may have moved, and its old lines can be too far left for this place.
    if (fence !== undefined) kept.push(withFrameOf(kept[fence] ?? was ?? withMarkerOf(old, withIndentOf(now, old, original, at, line)), line, fence === at ? undefined : now[fence]!, original[fence] === undefined ? undefined : was))
    else if (written.has(line)) kept.push(line)
    else kept.push(was === undefined ? withMarkerOf(old, withIndentOf(now, old, original, at, unescape(line))) : withBreakOf(restore(was, line), line))
  })
  const finish = (lines: readonly string[]): string => {
    const spaced = withGapsOf(old, original, fences, lines)
    const closedUp = spaced.filter((_, at) => fences[at] !== undefined || !BLANK.test(lines[at]!) || !isAddedBetween(old, original, at))
    const texts = [closedUp, spaced].map(found => found.flat().join('\n'))
    return texts.find((text, at) => text !== texts[at - 1] && same(text)) ?? lines.join('\n')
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

/**
 * For each line of a block of code, its fences included, where the block starts. Nothing in there is a sign of
 * Markdown, so none of the other rules here are for it. The editor closes every fence, with one of the same length.
 */
function fencesOf(lines: readonly string[]): (number | undefined)[] {
  let start: number | undefined
  return lines.map((line, at) => {
    const inside = start
    if (inside === undefined) return start = FENCE.test(line) ? at : undefined
    const [, before, fence] = FENCE.exec(lines[inside]!) as unknown as [string, string, string]
    if (line === below(before) + fence) start = undefined
    return inside
  })
}
/** A fence behind indentation, quote signs and the markers of lists. */
const FENCE = /^((?:[\s>]|[-*+]\s|\d{1,9}[.)]\s)*)(`{3,}(?!.*`)|~{3,})/
/** What stands before the lines that follow in the same item. */
const below = (before: string): string => before.replace(/[^\s>]/g, ' ')

/**
 * A line of a block of code, behind the indentation and quote signs the block has in the file.
 * @param frame a line of the file that starts with those.
 * @param opening the first line of the block as the editor wrote it, unless this is that line.
 * @param was the line in the file this one may be, which stays when it says the same.
 */
function withFrameOf(frame: string, line: string, opening: string | undefined, was: string | undefined): string {
  const [, written, fence] = FENCE.exec(opening ?? line) as unknown as [string, string, string]
  const start = FENCE.exec(frame)?.[1] ?? /^[\s>]*/.exec(frame)![0]
  const own = opening === undefined ? start : below(start)
  const code = line.slice(written.length)
  const old = opening === undefined ? was?.slice(own.length).trimEnd() : was && behind(was, columnsOf(own))
  const isClosing = opening !== undefined && line === below(written) + fence
  const isSame = old !== undefined && (isClosing ? new RegExp(`^ {0,3}${fence}${fence[0]}*[ \\t]*$`).test(old) : old === code)
  if (isSame) return was!
  return code === '' ? own.trimEnd() : own + code
}

/** A line without its first `width` columns, or as many as are indentation and quote signs. Of a tab that goes on behind them, spaces are left. */
function behind(line: string, width: number): string {
  let end = 0
  while (columnsOf(line.slice(0, end)) < width && /[\s>]/.test(line[end] ?? '')) end += 1
  return ' '.repeat(Math.max(0, columnsOf(line.slice(0, end)) - width)) + line.slice(end)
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
  const fence = /^((?:[ \t>]|[-*+][ \t]|\d+[.)][ \t])*)(?:```+(?!.*`)|~~~+)/.exec(line)
  if (fence !== null) return `${fence[1]!.replace(/\s+/g, '').replace(/[*+]/g, '-').replace(/\d+[.)]/g, '1.')}\`\`\``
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

/** Whether the editor put the line at `at` where the file has none, as between code and the text right below it. */
function isAddedBetween(old: readonly string[], original: readonly (number | undefined)[], at: number): boolean {
  /** An old line that is there no more, and so may be the one that changed. */
  const isGone = (line: number): boolean => line in old && !BLANK.test(old[line]!) && !original.includes(line)
  const [above, below] = [original[at - 1], original[at + 1]]
  if (above !== undefined) return below === undefined ? isGone(above + 1) : below === above + 1
  return below !== undefined && isGone(below - 1)
}

/** The editor closes up lists whose items have blank lines between them. Put those back before each line, for new items too. */
function withGapsOf(old: readonly string[], original: readonly (number | undefined)[], fences: readonly (number | undefined)[], lines: readonly string[]): string[][] {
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
    // Code of one empty line is as empty as none, and has its gap between the fences.
    const isEmptyCode = fences[at] === at - 1 && fences[at + 1] !== fences[at]
    const isInCode = fences[at] !== undefined && fences[at] !== at && !isEmptyCode
    gaps.push(at === 0 || isInCode || BLANK.test(line) || BLANK.test(lines[at - 1]!) ? [] : gap)
  }
  return lines.map((line, at) => [...gaps[at]!, line])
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
