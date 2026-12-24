/**
 * Keeps comments with the text they are about while the document is edited. The user's own changes move them along, and
 * bring them back when undone. After someone else's changes they are looked for by their text, as an agent may have put
 * it elsewhere or in other words. A comment that has lost its place says so.
 *
 * Only the state of the editor holds any of this: the document, what is saved and what can be undone stay as they are.
 */
import { Extension, type AnyExtension, type Editor } from '@tiptap/core'
import { isHistoryTransaction } from '@tiptap/pm/history'
import type { Node } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState, type Selection, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { isRevert } from './changes.ts'
import { FAR, Passages, isOverlapping, isSameText, type Anchor, type Found, type Range } from './passages.ts'

export interface Comment {
  readonly id: string
  readonly anchor: Anchor
  /** Nobody waits for anything there. It is drawn, but does not stand out. */
  readonly isDone?: boolean
}

/** A comment with the positions in the document its text is at now, if it has any. */
export type PlacedComment = Found & { readonly id: string }

/** Text a comment was on before a change, and where it was then. */
interface Words extends Range {
  readonly doc: Node
  readonly text: string
}

/** What the user has changed or deleted of the text of a comment, and may bring back. */
interface Past {
  /** The part of the document where it would come back. */
  readonly area: Range
  /** What the comment was on, oldest first, and how far from the start and the end of that part. */
  readonly words: readonly (Words & { readonly left: number; readonly right: number })[]
}

interface Mark {
  readonly comment: Comment
  readonly placed: PlacedComment
  readonly past: Past | undefined
}

interface Comments {
  readonly marks: readonly Mark[]
  readonly placed: readonly PlacedComment[]
  readonly active: string | undefined
  readonly decorations: DecorationSet
}

type Change = { readonly comments: readonly Comment[] } | { readonly active: string | undefined } | { readonly places: ReadonlyMap<string, Range> }

/** About as many steps as can be undone. */
const MOST = 100
/** Text that a change came no nearer to than this many letters is still the same, also when others say the same. */
const CLOSE = 8
/** So many letters beside text that comes back are compared, as another one may be just as far from an end. */
const BESIDE = 8
const LETTER = /[^\s\u200B\uFFFC]/

const key = new PluginKey<Comments>('md-editor-comments')

/** Marks the text of the comments. */
export const comments: AnyExtension = Extension.create({
  name: 'comments',
  addProseMirrorPlugins: () => [new Plugin<Comments>({
    key,
    state: {
      init: () => ({ marks: [], placed: [], active: undefined, decorations: DecorationSet.empty }),
      apply: (tr, was) => {
        const change = tr.getMeta(key) as Change | undefined
        if (!tr.docChanged && change === undefined) return was
        let marks = was.marks
        // Only what comes from elsewhere is kept out of the history.
        if (tr.docChanged) marks = marks.map(mark => tr.getMeta('addToHistory') === false ? afterTheirs(mark, tr) : afterOwn(mark, tr))
        if (change !== undefined && 'comments' in change) marks = withComments(marks, change.comments, tr.doc)
        if (change !== undefined && 'places' in change) marks = marks.map(mark => withPlace(mark, change.places.get(mark.comment.id), tr.doc))
        const active = change !== undefined && 'active' in change ? change.active : was.active
        const isSame = marks.length === was.placed.length && marks.every(({ placed }, at) => placed === was.placed[at])
        const placed = isSame ? was.placed : marks.map(({ placed }) => placed)
        const isDrawn = isSame && active === was.active && !tr.docChanged && marks.every((mark, at) => isDone(mark) === isDone(was.marks[at]!))
        return { marks, placed, active, decorations: isDrawn ? was.decorations : draw(tr.doc, marks, active) }
      },
    },
    props: { decorations: state => key.getState(state)?.decorations },
  })],
})

/** Show these comments and no others. One that is shown already stays where it is. */
export function setComments({ state, view }: Editor, comments: readonly Comment[]): void {
  const { marks } = key.getState(state)!
  if (marks.length === comments.length && marks.every(({ comment }, at) => isSameComment(comment, comments[at]!))) return
  view.dispatch(state.tr.setMeta(key, { comments } satisfies Change))
}

/** Say where the comments are that have lost their text, for those of which that is known. */
export function placeComments({ state, view }: Editor, places: ReadonlyMap<string, Range>): void {
  if (places.size > 0) view.dispatch(state.tr.setMeta(key, { places } satisfies Change))
}

/** Look for the text of a comment in any document, and if it is nowhere, for what it said at first. */
export function findIn(doc: Node, anchor: Anchor): Found {
  const found = textOf(doc).find(anchor)
  if (found.state !== 'lost' || anchor.original === undefined) return found
  // Whether other text was like that is not known.
  return textOf(doc).find({ ...anchor, exact: anchor.original, alike: anchor.alike ?? 0 })
}

/** Set off the text of one comment from that of the others. */
export function setActiveComment({ state, view }: Editor, id: string | undefined): void {
  if (activeComment(state) !== id) view.dispatch(state.tr.setMeta(key, { active: id } satisfies Change))
}

export const activeComment = (state: EditorState): string | undefined => key.getState(state)!.active

/** Where the comments are, in the order they were given in. The same array until something moves. */
export const commentsIn = (state: EditorState): readonly PlacedComment[] => key.getState(state)!.placed

/** The comments on the text at a position, the one on the shortest text first. */
export function commentsAt(state: EditorState, position: number): string[] {
  return placedIn(commentsIn(state)).filter(({ from, to }) => from <= position && position <= to).sort(byLength).map(({ id }) => id)
}

/** What to keep of a part of the document, to find it again. @returns undefined when there is no text in it. */
export function anchorOf(doc: Node, { from, to }: Range): Anchor | undefined {
  return textOf(doc).describe({ from, to })
}

/** All that is selected. Of several cells of a table, `from` and `to` of a selection are those of one of them only. */
export function selectedIn({ ranges }: Pick<Selection, 'ranges'>): Range {
  return { from: Math.min(...ranges.map(({ $from }) => $from.pos)), to: Math.max(...ranges.map(({ $to }) => $to.pos)) }
}

/** Whether there is text in a range that `anchorOf` could describe. */
export const hasText = (doc: Node, { from, to }: Range): boolean => LETTER.test(doc.textBetween(from, to, '\n'))

/**
 * The comments with another text, or other text around them, than what is kept of them says, with what to keep instead.
 * Saving these along with the document keeps them easy to find.
 */
export function outdatedComments(state: EditorState): Comment[] {
  return key.getState(state)!.marks.flatMap(({ comment: { id, anchor }, placed }) => {
    const now = 'from' in placed ? textOf(state.doc).describe(placed) : undefined
    if (now === undefined) return []
    const next = withOriginal(now, anchor)
    // Where in the document it is changes all the time, and matters only when nothing else tells it from another one.
    return isSameAnchor(next.alike === 1 ? next : { ...next, at: anchor.at }, anchor) ? [] : [{ id, anchor: next }]
  })
}

const isDone = ({ comment }: Mark): boolean => comment.isDone === true

const isSameComment = (a: Comment, b: Comment): boolean => a === b || a.id === b.id && (a.isDone ?? false) === (b.isDone ?? false) && isSameAnchor(a.anchor, b.anchor)

function isSameAnchor(a: Anchor, b: Anchor): boolean {
  return a === b || (['exact', 'prefix', 'suffix', 'heading', 'at', 'alike', 'original'] as const).every(name => a[name] === b[name])
    && a.line?.[0] === b.line?.[0] && a.line?.[1] === b.line?.[1]
}

const wordingOf = ({ original, exact }: Anchor): string => original ?? exact

/** A new description of text that is known by an old one. */
function withOriginal(anchor: Anchor, old: Anchor): Anchor {
  return isSameText(anchor.exact, wordingOf(old)) ? anchor : { ...anchor, original: wordingOf(old) }
}

function withComments(marks: readonly Mark[], comments: readonly Comment[], doc: Node): Mark[] {
  const known = new Map(marks.map(mark => [mark.comment.id, mark]))
  return comments.map((comment) => {
    const mark = known.get(comment.id)
    if (mark !== undefined && isSameAnchor(mark.comment.anchor, comment.anchor)) return isSameComment(mark.comment, comment) ? mark : { ...mark, comment }
    const found = findIn(doc, comment.anchor)
    const isElsewhere = mark === undefined || !('from' in mark.placed) || 'from' in found && !isOverlapping(found, mark.placed)
    // What is known from following every change is better than what a description that was just renewed says.
    return isElsewhere ? { comment, placed: { id: comment.id, ...found }, past: undefined } : at({ ...mark, comment }, doc, mark.placed as PlacedComment & Range)
  })
}

/** A comment that has lost its text, now that someone else knows where it is. */
function withPlace(mark: Mark, range: Range | undefined, doc: Node): Mark {
  const letters = range && lettersIn(doc, range)
  return letters === undefined || 'from' in mark.placed ? mark : at(mark, doc, letters)
}

/** Whether a change of the user's own brings back text that was there before. */
const bringsBack = (tr: Transaction): boolean => isHistoryTransaction(tr) || isRevert(tr)

/** Follow a change of the user's own. */
function afterOwn(mark: Mark, tr: Transaction): Mark {
  const { comment } = mark
  const was = 'from' in mark.placed ? mark.placed : undefined
  const range = was && follow(was, tr)
  // What may come back can be elsewhere: others have taken the text away, and it was found again in another place.
  if (range !== undefined && range.gap > 0 && follow(mark.past?.area ?? was!, tr).gap > 0) return moved(mark, range, tr)
  const [before, now] = [was && lettersIn(tr.before, was), range && lettersIn(tr.doc, range)]
  const past = pastAfter(mark, tr, before?.text === now?.text ? undefined : before)
  // Text next to what is left of it may be the rest, and so may what an undo brings back where there is nothing left.
  const back = past !== undefined && (now !== undefined || bringsBack(tr)) ? broughtBack(tr.doc, past, now) : undefined
  if (back !== undefined || now !== undefined) return at({ ...mark, past }, tr.doc, back ?? now!)
  // It may have been moved in one go, or cut out to be pasted. Then it is in what has been added.
  const mayBeBack = was !== undefined || bringsBack(tr) || /^(?:paste|drop)$/.test(String(tr.getMeta('uiEvent')))
  const added = mayBeBack ? addedIn(tr) : []
  const found = added.length > 0 ? lookFor(comment, past?.words.at(-1), tr.doc) : undefined
  if (found !== undefined && 'from' in found && added.some(({ from, to }) => from <= found.from && found.to <= to)) return { comment, placed: { id: comment.id, ...found }, past: undefined }
  return { comment, placed: was === undefined ? mark.placed : { id: comment.id, state: 'lost' }, past }
}

/** Follow a change that someone else made. */
function afterTheirs(mark: Mark, tr: Transaction): Mark {
  const { comment } = mark
  const was = 'from' in mark.placed ? mark.placed : undefined
  const range = was && follow(was, tr)
  if (range !== undefined && range.gap > FAR) return moved(mark, range, tr)
  const before = was && lettersIn(tr.before, was)
  const found = lookFor(comment, before === undefined ? mark.past?.words.at(-1) : { doc: tr.before, ...before }, tr.doc)
  if ('from' in found) {
    // The text it was on has not changed, yet another place looks more like it.
    if (range !== undefined && range.gap > 0 && !isOverlapping(found, range)) return { comment, placed: { id: comment.id, state: 'unsure' }, past: undefined }
    const past = pastAfter(mark, tr)
    return { comment, placed: { id: comment.id, ...found }, past: past !== undefined && past.area.from <= found.from && found.to <= past.area.to ? past : undefined }
  }
  if (found.state === 'unsure' && range !== undefined && range.gap > CLOSE) return moved(mark, range, tr)
  return { comment, placed: { id: comment.id, state: found.state }, past: pastAfter(mark, tr, before) }
}

/** What may be brought back after a change, with the text that the change has taken away. */
function pastAfter({ past }: Mark, tr: Transaction, gone?: Range & { readonly text: string }): Past | undefined {
  const outer = past?.area ?? gone
  if (outer === undefined) return undefined
  const area = { from: tr.mapping.map(outer.from, -1), to: tr.mapping.map(outer.to, 1) }
  // It is as wide as the change, if that is wider.
  const back = tr.mapping.invert()
  const [start, end] = [back.map(area.from, -1), back.map(area.to, 1)]
  const words = (past?.words ?? []).map(each => ({ ...each, left: each.left + outer.from - start, right: each.right + end - outer.to }))
  if (gone !== undefined) words.push({ doc: tr.before, ...gone, left: gone.from - start, right: end - gone.to })
  return { area, words: words.length > MOST ? [words[0]!, ...words.slice(1 - MOST)] : words }
}

/** Look for the text of a comment by what it was right before it was changed, or else by what is kept of it. */
function lookFor({ anchor }: Comment, last: Words | undefined, doc: Node): Found {
  const fresh = last && textOf(last.doc).describe(last)
  if (fresh === undefined) return findIn(doc, anchor)
  const found = textOf(doc).find(withOriginal(fresh, anchor))
  // The text may be back as it was at first. If it was never another one, what is kept knows less: others may say the same since.
  return found.state !== 'lost' || isSameText(fresh.exact, anchor.exact) ? found : findIn(doc, anchor)
}

/** Whether the letters right beside a position are those beside another one, before it with a negative `room` and behind it else. */
function isSameBeside(a: Node, atA: number, b: Node, atB: number, room: number): boolean {
  const least = Math.sign(room) * Math.min(Math.abs(room), BESIDE)
  const beside = (doc: Node, at: number): string => doc.textBetween(Math.max(0, Math.min(at, at + least)), Math.min(doc.content.size, Math.max(at, at + least)), '\n', '\uFFFC')
  return beside(a, atA) === beside(b, atB)
}

/** Where the longest text a comment was on has come back around what is left of it. */
function broughtBack(doc: Node, { area, words }: Past, left: Range | undefined): Range | undefined {
  const here = new PlainText(doc, area)
  for (const was of [...words].sort((a, b) => b.text.length - a.text.length)) {
    const places = here.placesOf(was.text).filter(place => left === undefined || place.from <= left.from && place.to >= left.to)
    // Else it is as far from one end as it was, behind the same letters. The undo may have taken something away on the other side of it as well.
    const isSure = left !== undefined && places.length === 1
    const [place, ...others] = isSure ? places : places.filter(({ from, to }) => from === area.from + was.left && isSameBeside(doc, from, was.doc, was.from, -was.left)
      || to === area.to - was.right && isSameBeside(doc, to, was.doc, was.to, was.right))
    if (place !== undefined && others.length === 0) return place
  }
  return undefined
}

/** A comment whose text is the same as before the change. */
function moved(mark: Mark, { from, to }: Range, tr: Transaction): Mark {
  const placed = mark.placed as PlacedComment & Range
  return { ...mark, placed: placed.from === from && placed.to === to ? placed : { ...placed, from, to }, past: pastAfter(mark, tr) }
}

/** A comment on the text in a range. */
function at(mark: Mark, doc: Node, { from, to }: Range): Mark {
  const state = isSameText(new PlainText(doc, { from, to }).text, wordingOf(mark.comment.anchor)) ? 'found' : 'changed'
  const { placed } = mark
  return { ...mark, placed: 'from' in placed && placed.state === state && placed.from === from && placed.to === to ? placed : { id: mark.comment.id, state, from, to } }
}

/** Where a range is after a change, without what was added at its ends, and how near to it anything has changed. */
function follow({ from, to }: Range, tr: Transaction): Range & { readonly gap: number } {
  let gap = Infinity
  for (const map of tr.mapping.maps) {
    map.forEach((start, end) => { gap = Math.min(gap, Math.max(0, start - to, from - end)) })
    ;[from, to] = [map.map(from, 1), map.map(to, -1)]
  }
  return { from, to, gap }
}

/** Where the text is that a change has added. */
function addedIn({ mapping, doc }: Transaction): Range[] {
  return mapping.maps.flatMap((map, at) => {
    const [ranges, rest] = [[] as Range[], mapping.slice(at + 1)]
    map.forEach((_start, _end, from, to) => { ranges.push({ from: rest.map(from, -1), to: rest.map(to, 1) }) })
    return ranges.filter(range => lettersIn(doc, range) !== undefined)
  })
}

/** The text in a range, without the spaces around it. */
function lettersIn(doc: Node, range: Range): Range & { readonly text: string } | undefined {
  if (range.from >= range.to) return undefined
  const plain = new PlainText(doc, range)
  const start = plain.text.search(LETTER)
  if (start === -1) return undefined
  let end = plain.text.length
  while (!LETTER.test(plain.text[end - 1]!)) end -= 1
  return { ...plain.rangeOf({ from: start, to: end }), text: plain.text.slice(start, end) }
}

/** The text of a document, one line for each paragraph, heading or table cell, and which position each letter is at. */
class PlainText {
  readonly text: string
  /** Where the text of each block starts, and at which position. */
  readonly #lines: { readonly start: number; readonly position: number; readonly size: number }[] = []
  readonly #headings: Range[] = []
  #passages: Passages | undefined

  constructor(doc: Node, { from, to }: Range = { from: 0, to: doc.content.size }) {
    const texts: string[] = []
    let start = 0
    doc.nodesBetween(from, to, (node, at) => {
      if (!node.isTextblock) return true
      const [first, last] = [Math.max(from, at + 1), Math.min(to, at + 1 + node.content.size)]
      if (first > last) return false
      // Everything in a line takes one position, and has to take one letter.
      const text = node.textBetween(first - at - 1, last - at - 1, undefined, leaf => leaf.type.name === 'hardBreak' ? '\n' : '\uFFFC')
      this.#lines.push({ start, position: first, size: text.length })
      if (node.type.name === 'heading') this.#headings.push({ from: start, to: start + text.length })
      texts.push(text)
      start += text.length + 1
      return false
    })
    this.text = texts.join('\n')
  }

  describe(range: Range): Anchor | undefined {
    return this.#asPassages().describe({ from: this.#offsetOf(range.from), to: this.#offsetOf(range.to) })
  }

  find(anchor: Anchor): Found {
    const found = this.#asPassages().find(anchor)
    return 'from' in found ? { ...found, ...this.rangeOf(found) } : found
  }

  placesOf(text: string): Range[] {
    const places: Range[] = []
    for (let from = this.text.indexOf(text); from !== -1; from = this.text.indexOf(text, from + 1)) places.push(this.rangeOf({ from, to: from + text.length }))
    return places
  }

  /** The positions of a part of the text. It ends behind its last letter, not in the next line. */
  rangeOf({ from, to }: Range): Range {
    return { from: this.#positionOf(from), to: this.#positionOf(to - 1) + 1 }
  }

  #asPassages(): Passages {
    return this.#passages ??= new Passages(this.text, this.#headings)
  }

  #positionOf(offset: number): number {
    const line = this.#lines[lastWhere(this.#lines, ({ start }) => start <= offset)]!
    return line.position + offset - line.start
  }

  #offsetOf(position: number): number {
    const line = this.#lines[lastWhere(this.#lines, line => line.position <= position)]
    return line === undefined ? 0 : line.start + Math.min(line.size, position - line.position)
  }
}

/** The text of the whole documents that were asked for last. */
const texts = new WeakMap<Node, PlainText>()
/** A few are enough. Comments hold on to documents from before many changes, and the text of each takes more room than what is new in it. */
let recent: readonly WeakRef<Node>[] = []
const KEPT = 4

function textOf(doc: Node): PlainText {
  const known = texts.get(doc)
  if (known !== undefined) return known
  const text = new PlainText(doc)
  texts.set(doc, text)
  const oldest = recent[KEPT - 1]?.deref()
  if (oldest !== undefined) texts.delete(oldest)
  recent = [new WeakRef(doc), ...recent.slice(0, KEPT - 1)]
  return text
}

/** The last of the items a condition is true for, when it is true for the first ones only. */
function lastWhere<Item>(items: readonly Item[], isTrue: (item: Item) => boolean): number {
  let [low, high] = [0, items.length]
  while (low < high) {
    const middle = low + high >> 1
    if (isTrue(items[middle]!)) low = middle + 1
    else high = middle
  }
  return low - 1
}

const placedIn = (comments: readonly PlacedComment[]): (PlacedComment & Range)[] => comments.filter(comment => 'from' in comment)

const byLength = (a: Range, b: Range): number => a.to - a.from - (b.to - b.from)

/** Text that several comments are on is one piece for each set of them, as elements of the page cannot overlap. */
function draw(doc: Node, marks: readonly Mark[], active: string | undefined): DecorationSet {
  const placed = placedIn(marks.map(({ placed }) => placed)).sort(byLength)
  const done = new Set(marks.filter(isDone).map(({ comment }) => comment.id))
  const edges = [...new Set(placed.flatMap(({ from, to }) => [from, to]))].sort((a, b) => a - b)
  return DecorationSet.create(doc, edges.slice(1).flatMap((to, at) => {
    const from = edges[at]!
    const here = placed.filter(comment => comment.from <= from && comment.to >= to)
    if (here.length === 0) return []
    return [Decoration.inline(from, to, {
      class: 'md-editor-comment',
      'data-comments': here.map(({ id }) => id).join(' '),
      ...here.some(({ id }) => id === active) && { 'data-active': '' },
      ...here.some(({ state }) => state === 'changed') && { 'data-changed': '' },
      ...here.every(({ id }) => done.has(id)) && { 'data-done': '' },
    })]
  }))
}
