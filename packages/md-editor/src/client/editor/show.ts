/**
 * Puts what someone else wrote into the open editor, and touches nothing that is the same in both. The caret, a word
 * that is being composed and what the user can undo are all somewhere in the rest, and that may well be the next item
 * of a list.
 */
import { Fragment, type Node } from '@tiptap/pm/model'
import { Selection, type TextSelection, type Transaction } from '@tiptap/pm/state'
import { isBlank } from '../markdown/markdown.ts'

/** How much is compared for one change, about 50 ms. Beyond that only the node with the caret is looked for. */
const MOST = 1_000_000
/** How far around the caret its text is compared; less in a text of hundreds of kilobytes. */
const NEAR = 200
/** As much text before the caret says for sure where it was. */
const SURE = 12

/** Make the document of `tr` show `after`, with the caret in the text it is in now. */
export function showBlocks(tr: Transaction, after: readonly Node[]): void {
  const places = placesIn(tr.doc, 0)
  // Empty lines between blocks are not in the file: neither one the user just made, nor the one Tiptap keeps at the end.
  const before = places.filter(({ node }) => !isBlank(node))
  // An empty document has a title though, and that is the title of what comes.
  if (before.length === 0 && tr.doc.firstChild!.eq(after[0]!)) return
  const change = new Change(tr)
  change.showNodes(before.length > 0 ? before : places, 0, after)
  change.placeCaret()
}

interface Place {
  readonly node: Node
  readonly from: number
  readonly to: number
}

function placesIn(parent: Node, start: number): Place[] {
  const places: Place[] = []
  parent.forEach((node, offset) => { places.push({ node, from: start + offset, to: start + offset + node.nodeSize }) })
  return places
}

/** Goes from the end of the document to the start, so nothing that is left to do has moved. */
class Change {
  readonly #tr: Transaction
  readonly #hasCaret: boolean
  #caret: number
  /** The text the caret is in, and where. */
  readonly #text: string
  readonly #offset: number
  /** Its line of that text. */
  readonly #line: Pairs
  #left = MOST

  constructor(tr: Transaction) {
    this.#tr = tr
    this.#hasCaret = (tr.selection as Partial<TextSelection>).$cursor != null
    this.#caret = tr.selection.head
    const { parent, parentOffset } = tr.selection.$head
    this.#text = lettersOf(parent.content)
    this.#offset = parentOffset
    this.#line = pairsOf(this.#text.slice(startOfLine(this.#text, parentOffset), endOfLine(this.#text, parentOffset)))
  }

  /** @param start where the content of their parent starts. */
  showNodes(before: readonly Place[], start: number, after: readonly Node[]): void {
    const origin = this.#pair(before, after)
    let was = before.length
    let now = after.length
    for (let at = after.length - 1; at >= -1; at -= 1) {
      const from = at === -1 ? -1 : origin[at]
      if (from === undefined) continue
      const place = before[from]
      const isGone = from + 1 < was
      if (isGone || at + 1 < now) this.#replace(isGone ? before[from + 1]!.from : place?.to ?? start, isGone ? before[was - 1]!.to : place?.to ?? start, Fragment.from(after.slice(at + 1, now)))
      if (place !== undefined) this.#showNode(place, after[at]!)
      was = from
      now = at
    }
  }

  placeCaret(): void {
    if (!this.#tr.docChanged || !this.#hasCaret) return
    const at = this.#tr.doc.resolve(this.#caret)
    // Not between the two halves of an emoji.
    const isInside = /^[\uDC00-\uDFFF]/.test(at.nodeAfter?.text ?? '')
    const near = isInside ? this.#tr.doc.resolve(this.#caret + 1) : at
    // Only in text: a rule that is selected would be gone with the next key.
    this.#tr.setSelection(Selection.findFrom(near, -1, true) ?? Selection.findFrom(near, 1, true) ?? Selection.near(near))
  }

  #showNode({ node: was, from }: Place, now: Node): void {
    if (was.eq(now)) return
    if (was.isTextblock) this.#showText(from + 1, was.content, now.content, this.#caret - from - 1)
    else this.showNodes(placesIn(was, from + 1), from + 1, now.children)
    if (!was.sameMarkup(now)) this.#tr.setNodeMarkup(from, undefined, now.attrs, now.marks)
  }

  /** @param caret where the caret is in `was`. A change in its line is made on both sides of it. */
  #showText(start: number, was: Fragment, now: Fragment, caret = -1): void {
    const from = was.findDiffStart(now)
    if (from === null) return
    const { a, b } = was.findDiffEnd(now)!
    // From "aa" to "a" both ends count the same letter.
    const twice = Math.max(0, from - Math.min(a, b))
    // For the same reason a line that is added may start before `from`, if the next one starts like it.
    const spot = caret >= 0 && caret <= was.size && isInLine(this.#text, caret, Math.min(from, a, b), a + twice) ? spotOf(caret, this.#text, lettersOf(now)) : undefined
    if (spot === undefined) {
      const at = twice === 0 ? from : wholeWords(from - twice, from, lettersOf(a < b ? now : was))
      this.#replace(start + at, start + a + twice - from + at, now.cut(at, b + twice - from + at))
    } else {
      this.#showText(start + caret, was.cut(caret), now.cut(spot))
      this.#showText(start, was.cut(0, caret), now.cut(0, spot))
      this.#caret = start + spot
    }
  }

  #replace(from: number, to: number, content: Fragment): void {
    this.#tr.replaceWith(from, to, content)
    // What is added right at the caret goes behind it: the user may be in the middle of a word there.
    if (to <= this.#caret && from < this.#caret) this.#caret += content.size - (to - from)
    else if (from < this.#caret) this.#caret = from + (this.#spotIn(content) ?? Math.min(this.#caret - from, content.size))
  }

  /** Where the text with the caret is in what comes for it, such as a list that was made of paragraphs. */
  #spotIn(content: Fragment): number | undefined {
    let spot: number | undefined
    let most = this.#line.size / 2
    content.descendants((node, position) => {
      const shared = node.isTextblock ? inCommon(this.#line, pairsIn(node)) : 0
      if (shared > most) [spot, most] = [position + 1 + (spotOf(this.#offset, this.#text, lettersOf(node.content)) ?? 0), shared]
    })
    return spot
  }

  /** For each node of `after` the index of the one in `before` that it was. The pairs are in order, and keep the most text. */
  #pair(before: readonly Place[], after: readonly Node[]): (number | undefined)[] {
    const origin = after.map((): number | undefined => undefined)
    let start = 0
    while (start < before.length && start < after.length && before[start]!.node.eq(after[start]!)) origin[start] = start++
    let [high, end] = [before.length, after.length]
    while (high > start && end > start && before[high - 1]!.node.eq(after[end - 1]!)) origin[--end] = --high

    const news = after.slice(start, end)
    let olds = Array.from({ length: high - start }, (_, step) => start + step)
    const sizeOf = (nodes: readonly Node[]): number => nodes.reduce((size, node) => size + node.nodeSize, 0)
    const work = Math.min(sizeOf(olds.map(at => before[at]!.node)) * news.length, sizeOf(news) * olds.length)
    if (work > this.#left) olds = olds.filter(at => this.#isIn(before[at]!))
    else this.#left -= work
    if (olds.length === 0 || news.length === 0) return origin

    const [was, now] = [olds.map(at => pairsIn(before[at]!.node)), news.map(pairsIn)]
    const width = news.length + 1
    /** What each two nodes have in common, and the most that those from each two on can keep. */
    const [shared, kept] = [new Float64Array(olds.length * width), new Float64Array((olds.length + 1) * width)]
    for (let row = olds.length - 1; row >= 0; row -= 1) {
      const place = before[olds[row]!]!
      const isOwn = this.#isIn(place)
      for (let column = news.length - 1; column >= 0; column -= 1) {
        const at = row * width + column
        const own = isOwn ? closest(this.#line, news[column]!) : 0
        const score = likeness(place.node, news[column]!, was[row]!, now[column]!, isOwn && own * 2 >= this.#line.size)
        // The node the user is in counts for more than all the rest, and most of all the line in it.
        shared[at] = isOwn && score > 0 ? (own * MOST + score) * MOST : score
        kept[at] = Math.max(kept[at + 1]!, kept[at + width]!, shared[at]! > 0 ? shared[at]! + kept[at + width + 1]! : 0)
      }
    }
    for (let row = 0, column = 0; row < olds.length && column < news.length;) {
      const at = row * width + column
      if (shared[at]! > 0 && kept[at] === shared[at]! + kept[at + width + 1]!) origin[start + column++] = olds[row++]
      else if (kept[at] === kept[at + 1]) column += 1
      else row += 1
    }
    return origin
  }

  #isIn({ from, to }: Place): boolean {
    return from < this.#caret && this.#caret < to
  }
}

/** A text as every two letters that stand side by side in it, and how often. */
interface Pairs {
  readonly size: number
  readonly counts: ReadonlyMap<number, number>
}

const pairsIn = (node: Node): Pairs => pairsOf(node.isTextblock ? lettersOf(node.content) : node.textContent)

function pairsOf(line: string): Pairs {
  const text = `\n${line}\n`
  const counts = new Map<number, number>()
  for (let at = 1; at < text.length; at += 1) {
    const pair = text.charCodeAt(at - 1) << 16 | text.charCodeAt(at)
    counts.set(pair, (counts.get(pair) ?? 0) + 1)
  }
  return { size: text.length - 1, counts }
}

function inCommon(a: Pairs, b: Pairs): number {
  const [few, many] = a.counts.size < b.counts.size ? [a, b] : [b, a]
  let shared = 0
  for (const [pair, count] of few.counts) shared += Math.min(count, many.counts.get(pair) ?? 0)
  return shared
}

/**
 * How much a node looks like another one; not at all when it is more likely a different one that took its place.
 * @param isSame whether a part of it says that it is not.
 */
function likeness(was: Node, now: Node, a: Pairs, b: Pairs, isSame: boolean): number {
  if (was.type !== now.type) return 0
  const shared = inCommon(a, b)
  // In a list, a table or a longer item any part can still be the same one.
  if (!isSame && (isOneText(was) || isOneText(now)) && shared * 2 < Math.min(a.size, b.size)) return 0
  return shared * 2 + (shared === a.size && shared === b.size && was.eq(now) ? 1 : 0)
}

function isOneText(node: Node): boolean {
  return node.isTextblock || node.childCount === 1 && isOneText(node.firstChild!)
}

/** The most that any text in a node has in common with a line. */
function closest(line: Pairs, node: Node): number {
  return node.isTextblock ? inCommon(line, pairsIn(node)) : node.children.reduce((most, child) => Math.max(most, closest(line, child)), 0)
}

const lettersOf = (content: Fragment): string => content.textBetween(0, content.size, undefined, node => node.type.name === 'hardBreak' ? '\n' : '\uFFFC')

/**
 * Where a part starts that is only in `text`, when it may be anywhere from `first` to `last`. Between "a" and "b c"
 * a line "b d" is new, not "d", a line break and "b": those are what the user wrote, and would take the rest along in an undo.
 */
function wholeWords(first: number, last: number, text: string): number {
  for (const isStart of [(at: number) => text[at] === '\n', (at: number) => at === 0 || text[at - 1] === '\n', (at: number) => text[at] === ' ']) {
    for (let at = first; at <= last; at += 1) if (isStart(at)) return at
  }
  return last
}

/** Whether anything from `first` to `last` is in the line of the caret. */
const isInLine = (text: string, caret: number, first: number, last: number): boolean => startOfLine(text, caret) <= last && first <= endOfLine(text, caret)
const startOfLine = (text: string, caret: number): number => text.slice(0, caret).lastIndexOf('\n') + 1
const endOfLine = (text: string, caret: number): number => `${text}\n`.indexOf('\n', caret)

/** Where the text on both sides of the caret is in `now`, or the most of it. Its own line comes before those around it. */
function spotOf(caret: number, was: string, now: string): number | undefined {
  const [before, behind] = [caret - startOfLine(was, caret), endOfLine(was, caret) - caret]
  const [fromStart, fromEnd] = [caret, now.length - was.length + caret]
  const far = Math.min(NEAR, Math.max(SURE, Math.floor(MOST * 20 / now.length)))
  let spot: number | undefined
  let most = 0
  let nearest = 0
  for (let at = 0; at <= now.length; at += 1) {
    let start = 0
    while (start < Math.min(far, at, caret) && now[at - 1 - start] === was[caret - 1 - start]) start += 1
    let end = 0
    while (end < Math.min(far, now.length - at, was.length - caret) && now[at + end] === was[caret + end]) end += 1
    // What is added right at the caret goes behind it, however much of the line is behind that.
    const isSure = start >= Math.min(SURE, before) && (before > 0 || at === 0 || now[at - 1] === '\n')
    const same = ((isSure ? NEAR * 2 : 0) + Math.min(start, before) + Math.min(end, behind)) * NEAR * 2 + start + end
    const distance = Math.min(Math.abs(at - fromStart), Math.abs(at - fromEnd))
    if (same > most || same === most && spot !== undefined && distance < nearest) [spot, most, nearest] = [at, same, distance]
  }
  return spot
}
