/**
 * Shows in the open document what someone else has changed in it: what they added stands out, and what they removed is
 * still there, struck through. Each change can be taken back on its own, in any order.
 *
 * What was removed is only drawn. The document, what is saved, what can be undone and what is copied know nothing of it.
 */
import { Extension, type AnyExtension, type Editor } from '@tiptap/core'
import { closeHistory, isHistoryTransaction } from '@tiptap/pm/history'
import { Fragment, type Node } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state'
import { AddMarkStep, RemoveMarkStep, ReplaceAroundStep, ReplaceStep, Step, StepMap, StepResult, Transform, type Mappable, type Mapping } from '@tiptap/pm/transform'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { isBlank } from '../markdown/markdown.ts'

interface Range {
  readonly from: number
  readonly to: number
}

/** A change as a list shows it. Where `from` and `to` are the same, something was removed and nothing added. */
export interface TextChange extends Range {
  readonly id: string
  /** What was there and what is there now, each on one line, and cut when it is long. Either may be empty. */
  readonly removed: string
  readonly added: string
  /** Set when the words are the same, and only their form has changed, such as bold text or the level of a heading. */
  readonly restyled?: true
  /** The heading it is under. */
  readonly heading?: string
}

/** Words within a paragraph, whole blocks within the same parent, or a block that has only got other attributes. */
type Kind = 'text' | 'blocks' | 'attributes'

interface Difference extends Range {
  readonly kind: Kind
  /** What was there; for attributes, the block that had others. */
  readonly was: Fragment
  readonly restyled: boolean
}

/** Where something else is now, and what was there. */
interface Replaced {
  readonly change: Range
  readonly kind: Kind
  readonly was: Fragment
}

interface Hunk extends Replaced {
  readonly change: TextChange
}

interface Changes {
  /** In the order of the document. None is inside another one, except in a block that has got other attributes. */
  readonly hunks: readonly Hunk[]
  readonly list: readonly TextChange[]
  readonly active: string | undefined
  readonly decorations: DecorationSet
}

type News = { readonly hunks: readonly Hunk[] } | { readonly active: string | undefined } | { readonly reverted: readonly Hunk[] }

const NONE: Changes = { hunks: [], list: [], active: undefined, decorations: DecorationSet.empty }
/** How long a text in a list is, and how much is drawn of what was removed at one place. */
const SHORT = 120
const DRAWN = 4000

const key = new PluginKey<Changes>('md-editor-changes')

/** Goes on across editors, so that no two changes have the same id. */
let count = 0

/** Shows the changes in the text. */
export const changes: AnyExtension = Extension.create({
  name: 'changes',
  addProseMirrorPlugins: () => [new Plugin<Changes>({
    key,
    state: { init: () => NONE, apply },
    props: { decorations: state => key.getState(state)?.decorations },
  })],
})

/**
 * Show how the document differs from `before`, or nothing any more without it.
 * @param before - a document of the editor's own schema.
 */
export function setBefore({ state, view }: Editor, before: Node | undefined): void {
  const { hunks: known } = key.getState(state)!
  const found = before === undefined ? [] : hunksOf(differencesOf(before, state.doc), known, state.doc)
  if (found.length === known.length && found.every((hunk, at) => hunk === known[at])) return
  view.dispatch(state.tr.setMeta(key, { hunks: found } satisfies News))
}

/** The changes that are left, in the order of the document. The same array until one of them is another one, or elsewhere. */
export const changesIn = (state: EditorState): readonly TextChange[] => key.getState(state)!.list

/** The change at a position, the smallest one if there are several: the words in a block matter more than the block. */
export function changeAt(state: EditorState, position: number): TextChange | undefined {
  const here = key.getState(state)!.hunks.filter(({ change: { from, to } }) => from <= position && position <= to)
  return here.sort((a, b) => lengthOf(a.change) - lengthOf(b.change))[0]?.change
}

/** Set off one change from the others. */
export function activateChange({ state, view }: Editor, id: string | undefined): void {
  if (key.getState(state)!.active !== id) view.dispatch(state.tr.setMeta(key, { active: id } satisfies News))
}

/**
 * Put back what was there before these changes, or before all that are left. It is an edit of the user's own, and one undo takes it back.
 * @returns whether there is any of them.
 */
export function revertChanges(editor: Editor, ids?: readonly string[]): boolean {
  const { hunks } = key.getState(editor.state)!
  return revert(editor, ids === undefined ? hunks : hunks.filter(({ change }) => ids.includes(change.id)))
}

/**
 * Says in the history that something was put back, and does nothing itself. An undo brings it out the other way round, and a redo as it
 * was. When others have removed all that was put back, there is nothing left to undo, and it goes as well.
 */
class RevertStep extends Step {
  readonly id: string
  /** Where that is. */
  readonly ranges: readonly Range[]
  readonly isUndone: boolean

  constructor(id: string, ranges: readonly Range[], isUndone = false) {
    super()
    this.id = id
    this.ranges = ranges
    this.isUndone = isUndone
  }

  apply(doc: Node): StepResult { return StepResult.ok(doc) }
  override getMap(): StepMap { return StepMap.empty }
  invert(): RevertStep { return new RevertStep(this.id, this.ranges, !this.isUndone) }

  /** As a step that replaces something does it. */
  map(mapping: Mappable): RevertStep | null {
    const ranges = this.ranges.flatMap((range) => {
      const [from, to] = [mapping.mapResult(range.from, 1), mapping.mapResult(range.to, -1)]
      return from.deletedAcross && to.deletedAcross ? [] : [{ from: from.pos, to: Math.max(from.pos, to.pos) }]
    })
    return ranges.length === 0 ? null : new RevertStep(this.id, ranges, this.isUndone)
  }

  toJSON(): object { return { stepType: 'revert', id: this.id, ranges: this.ranges, isUndone: this.isUndone } }
}

let reverts = 0

/** Of all the times the user has put something back, those that stand after `tr`. */
export function standingAfter(tr: Transaction, before: readonly string[]): readonly string[] {
  return tr.steps.reduce((standing, step) => !(step instanceof RevertStep) ? standing
    : step.isUndone ? standing.filter(id => id !== step.id) : [...standing, step.id], before)
}

/** A document without some changes, and where a part of it is with them, along with all that has come in its place. */
export interface Original {
  readonly doc: Node
  readonly placeOf: (range: Range) => Range
}

/** The document without the changes. @returns undefined when nothing has changed. */
export function withoutChanges(state: EditorState): Original | undefined {
  const { hunks } = key.getState(state)!
  return hunks.length === 0 ? undefined : originalOf(state.doc, hunks)
}

/** The same for all that differs between two documents of one schema, whether or not any of it is shown. */
export function comparedWith(before: Node, doc: Node): Original {
  return originalOf(doc, differencesOf(before, doc).map(({ kind, was, from, to }) => ({ kind, was, change: { from, to } })))
}

/** The document without some of the changes, which stay as they are. */
export function documentWithout(state: EditorState, ids: readonly string[]): Node {
  return putBack(new Transform(state.doc), key.getState(state)!.hunks.filter(({ change }) => ids.includes(change.id))).doc
}

function originalOf(changed: Node, changes: readonly Replaced[]): Original {
  const { doc, mapping } = putBack(new Transform(changed), changes)
  const forward = mapping.invert()
  /** Only a place in the middle of what was replaced goes to the edge of what is there instead. */
  const map = (position: number, inwards: -1 | 1): number => forward.mapResult(position, inwards).deletedAcross ? forward.map(position, -inwards) : forward.map(position, inwards)
  return { doc, placeOf: ({ from, to }) => ({ from: map(from, 1), to: map(to, -1) }) }
}

/** Whether a change of the document puts back what others have changed. */
export function isRevert(tr: Transaction): boolean {
  const news = tr.getMeta(key) as News | undefined
  return news !== undefined && 'reverted' in news
}

/**
 * Whether the user has only written beside these changes, or taken some of them back. The document without those that are left is then
 * what it was before others changed it, with what the user has written.
 * @param done - what was done to the document, one after the other.
 * @param changes - where they were before that.
 */
export function isBeside(done: readonly Transaction[], changes: readonly Range[]): boolean {
  done = done.filter(tr => tr.docChanged && !isLineAtEnd(tr))
  const [first, ...others] = done
  if (first === undefined || others.length === 0 && isRevert(first)) return true
  // An undo can bring back what others wrote, which nobody would take for theirs then.
  if (done.some(tr => tr.getMeta('addToHistory') === false || isHistoryTransaction(tr))) return false
  return changes.every(({ from, to }) => done.every((tr) => {
    // What was removed at the end of a paragraph could be on either side of a new one that begins there.
    const away = isInText(tr) ? 0 : 1
    return tr.steps.every((step) => {
      // Nobody can say of any other what it was done to.
      if (!(step instanceof ReplaceStep || step instanceof ReplaceAroundStep || step instanceof AddMarkStep || step instanceof RemoveMarkStep)) return false
      if (step.from < to + away && step.to > from - away) return false
      const map = step.getMap()
      ;[from, to] = [map.map(from, 1), from === to ? map.map(to, 1) : map.map(to, -1)]
      return true
    })
  }))
}

/** Whether nothing was done but to add an empty line at the end. Tiptap keeps one there, and no file has it. */
const isLineAtEnd = ({ before, steps }: Transaction): boolean => steps.length === 1 && steps.every(step =>
  step instanceof ReplaceStep && step.from === before.content.size && step.to === step.from && step.slice.content.content.every(isBlank))

function revert({ state, view }: Editor, hunks: readonly Hunk[]): boolean {
  if (hunks.length === 0) return false
  const tr = putBack(state.tr, hunks)
  const ranges = tr.mapping.maps.flatMap((map, at) => {
    const { mapping } = tr
    const found: Range[] = []
    map.forEach((_start, _end, from, to) => { found.push({ from: mapping.slice(at + 1).map(from, 1), to: mapping.slice(at + 1).map(to, -1) }) })
    return found
  })
  tr.step(new RevertStep(`revert-${reverts += 1}`, ranges))
  // Not one step with what the user has typed right before.
  view.dispatch(closeHistory(tr.setMeta(key, { reverted: hunks } satisfies News)))
  return true
}

function putBack<T extends Transform>(tr: T, changes: readonly Replaced[]): T {
  // From the end, so that the places of the others stay as they are.
  for (const { kind, change: { from, to }, was } of [...changes].reverse()) {
    if (kind === 'attributes') tr.setNodeMarkup(from, undefined, was.firstChild!.attrs)
    else tr.replaceWith(from, to, was)
  }
  return tr
}

function apply(tr: Transaction, was: Changes): Changes {
  const news = tr.getMeta(key) as News | undefined
  if (news === undefined && (!tr.docChanged || was.hunks.length === 0)) return was
  if (news !== undefined && 'hunks' in news) return drawn(news.hunks, was.active, tr.doc)
  if (news !== undefined && 'active' in news && !tr.docChanged) return pointedAt(was, news.active, tr.doc)
  const hunks = follow(was.hunks, news !== undefined && 'reverted' in news ? news.reverted : [], tr)
  // Drawing anew takes long with many changes in a long document, and this happens at each letter.
  return hunks.length < was.hunks.length || !isInText(tr) ? drawn(hunks, was.active, tr.doc)
    : { ...was, hunks, list: listOf(hunks), decorations: kept(was, hunks, tr) }
}

function drawn(hunks: readonly Hunk[], active: string | undefined, doc: Node): Changes {
  if (hunks.length === 0) return NONE
  return {
    hunks,
    list: listOf(hunks),
    active,
    decorations: DecorationSet.create(doc, hunks.flatMap(hunk => draw(hunk, hunk.change.id === active, doc))),
  }
}

const lists = new WeakMap<readonly Hunk[], readonly TextChange[]>()

function listOf(hunks: readonly Hunk[]): readonly TextChange[] {
  const list = lists.get(hunks) ?? hunks.map(({ change }) => change)
  lists.set(hunks, list)
  return list
}

/** Another change is set off now. */
function pointedAt(was: Changes, id: string | undefined, doc: Node): Changes {
  const next = was.hunks.find(({ change }) => change.id === id)
  const last = was.hunks.find(({ change }) => change.id === was.active)
  const old = last === undefined ? [] : marksOf(last, was.decorations)
  const decorations = was.decorations.remove([...old, ...next === undefined ? [] : marksOf(next, was.decorations)])
  return { ...was, active: next?.change.id, decorations: decorations.add(doc, [...last === undefined || last === next ? [] : draw(last, false, doc), ...next === undefined ? [] : draw(next, true, doc)]) }
}

const marksOf = ({ change: { id, from, to } }: Hunk, decorations: DecorationSet): Decoration[] => decorations.find(from, to, spec => spec.change === id)

/** Whether a change stays within paragraphs, and leaves all blocks as they are. */
function isInText({ steps, docs }: Transaction): boolean {
  return steps.every((step, at) => {
    if (!(step instanceof ReplaceStep) || step.slice.openStart > 0 || step.slice.openEnd > 0) return false
    const $from = docs[at]!.resolve(step.from)
    return $from.parent.isTextblock && $from.sameParent(docs[at]!.resolve(step.to))
  })
}

/** What is drawn after the text has changed. What was removed is drawn right before a letter, and goes with it when that is deleted. */
function kept({ hunks: before, active, decorations }: Changes, hunks: readonly Hunk[], tr: Transaction): DecorationSet {
  const now = decorations.map(tr.mapping, tr.doc)
  const isLost = (hunk: Hunk, at: number): boolean => hunk !== before[at] && isTouched(before[at]!.change, tr.mapping) && !marksOf(hunk, now).some(({ from, to }) => from === to)
  return now.add(tr.doc, hunks.filter(isLost).flatMap(hunk => drawRemoved(hunk, hunk.change.id === active, tr.doc)))
}

function follow(hunks: readonly Hunk[], reverted: readonly Hunk[], tr: Transaction): readonly Hunk[] {
  // What is put back at the place of one change stands behind the one before it, also when nothing is left between the two.
  const first = reverted[0] === undefined ? 0 : hunks.indexOf(reverted[0])
  const gone = new Set(reverted)
  const left = hunks.flatMap((hunk, at) => gone.has(hunk) ? [] : moved(hunk, tr.mapping, tr.doc, at < first ? -1 : 1) ?? [])
  return left.length === hunks.length && left.every((hunk, at) => hunk === hunks[at]) ? hunks : left
}

/** Where a change is after another one. What is added at its edges is not a part of it. @returns undefined when its place is gone. */
function moved(hunk: Hunk, mapping: Mapping, doc: Node, side: -1 | 1): Hunk | undefined {
  const { kind, change } = hunk
  let range: Range
  if (kind === 'attributes') {
    const { pos: from, deletedAfter } = mapping.mapResult(change.from, 1)
    const node = deletedAfter ? null : doc.nodeAt(from)
    // The user has made it another kind of block since, or put it back by hand, as with the box of a task.
    if (node === null) return undefined
    range = { from, to: from + node.nodeSize }
  } else if (lengthOf(change) === 0) {
    const { pos, deletedAcross } = mapping.mapResult(change.from, side)
    if (deletedAcross) return undefined
    range = { from: pos, to: pos }
  } else {
    range = { from: mapping.map(change.from, 1), to: mapping.map(change.to, -1) }
    if (range.from >= range.to) return undefined
  }
  if (isTouched(change, mapping)) return { ...hunk, change: { ...change, ...range, ...textsOf(hunk, range, doc) } }
  return range.from === change.from && range.to === change.to ? hunk : { ...hunk, change: { ...change, ...range } }
}

function isTouched({ from, to }: Range, { maps }: Mapping): boolean {
  let isIn = false
  for (const map of maps) {
    map.forEach((start, end) => { isIn ||= start <= to && from <= end })
    ;[from, to] = [map.map(from, 1), map.map(to, -1)]
  }
  return isIn
}

function draw(hunk: Hunk, isActive: boolean, doc: Node): Decoration[] {
  const { kind, change: { id, from, to, restyled } } = hunk
  const attributes = (name: string): { class: string; 'data-change': string } => ({ class: isActive ? `${name} is-active` : name, 'data-change': id })
  const spec = { change: id }
  if (kind === 'attributes') return [Decoration.node(from, to, attributes('md-editor-restyled'), spec)]
  const out = drawRemoved(hunk, isActive, doc)
  if (kind === 'text') return from < to ? [...out, Decoration.inline(from, to, attributes(restyled ? 'md-editor-restyled' : 'md-editor-added'), spec)] : out
  doc.nodesBetween(from, to, (node, at) => {
    const isWhole = node.isBlock && at >= from && at + node.nodeSize <= to
    if (isWhole) out.push(Decoration.node(at, at + node.nodeSize, attributes(restyled ? 'md-editor-restyled' : 'md-editor-added-block'), spec))
    return !isWhole
  })
  return out
}

function drawRemoved({ kind, was, change: { id, from, restyled } }: Hunk, isActive: boolean, doc: Node): Decoration[] {
  if (restyled || was.size === 0) return []
  /** Behind the caret, so that backspace takes the letter beside it and not one beyond what was removed. */
  const place = (at: number, side: number, make: () => HTMLElement): Decoration => {
    const toDOM = (): HTMLElement => {
      const element = make()
      element.classList.add('md-editor-removed', ...isActive ? ['is-active'] : [])
      element.dataset.change = id
      element.contentEditable = 'false'
      return element
    }
    // Text that was bold or a link is drawn as such.
    return Decoration.widget(from, toDOM, { side, change: id, key: `${id} ${at} ${isActive}`, ignoreSelection: true, marks: kind === 'text' ? was.firstChild!.marks : [] })
  }
  if (kind === 'text') return [place(0, 1, () => struck(visible(plain(was))))]
  if (doc.resolve(from).parent.type.spec.tableRole !== 'table') return [place(0, 1, () => struckLines(was.content.flatMap(linesOf)))]
  // Only rows can stand among rows.
  return was.content.map((row, at) => place(at, at + 1, () => {
    const element = document.createElement('tr')
    element.append(...row.children.map(({ content }) => {
      const cell = document.createElement('td')
      cell.append(struck(plain(content)))
      return cell
    }))
    return element
  }))
}

const struck = (text: string): HTMLElement => Object.assign(document.createElement('del'), { textContent: cut(text, DRAWN) })

function struckLines(lines: readonly string[]): HTMLElement {
  const element = document.createElement('del')
  element.className = 'is-block'
  let left = DRAWN
  for (const line of lines) {
    if (left <= 0) break
    element.append(Object.assign(document.createElement('div'), { textContent: cut(line, left) }))
    left -= line.length + 1
  }
  return element
}

const cut = (text: string, most: number): string => text.length > most ? `${text.slice(0, most).trimEnd()}…` : text

/** What a list says of a change that is at `range`. */
function textsOf({ kind, was }: Pick<Hunk, 'kind' | 'was'>, { from, to }: Range, doc: Node): Pick<TextChange, 'removed' | 'added'> {
  if (kind === 'attributes') return { removed: short(described(was.firstChild!)), added: short(described(doc.nodeAt(from)!)) }
  const now = doc.slice(from, to).content
  if (kind === 'blocks') return { removed: short(was.content.flatMap(linesOf).join('\n')), added: short(now.content.flatMap(linesOf).join('\n')) }
  const [removed, added] = [plain(was), plain(now)]
  // A link to somewhere else looks the same, and so may the name of another picture.
  const [before, address] = [addressIn(was), addressIn(now)]
  if (removed === added && before !== undefined && address !== undefined && before !== address) return { removed: short(before), added: short(address) }
  return { removed: short(visible(removed)), added: short(visible(added)) }
}

/** A block with the attribute that people see. */
function described(node: Node): string {
  const text = linesOf(node).join('\n')
  switch (node.type.name) {
    case 'heading': return `${'#'.repeat(node.attrs.level as number)} ${text}`
    case 'taskItem': return `${node.attrs.checked === true ? '☑' : '☐'} ${text}`
    case 'codeBlock': return (node.attrs.language as string | null) ?? text
    default: return text
  }
}

function addressIn({ content }: Fragment): string | undefined {
  const [link] = content.flatMap(({ marks }) => marks.filter(mark => mark.type.name === 'link'))
  return (link?.attrs.href ?? content.find(node => node.type.name === 'image')?.attrs.src ?? undefined) as string | undefined
}

const short = (text: string): string => cut(text.replace(/\s+/g, ' ').trim(), SHORT)

/** Something to see where only a line break or a space was. */
const visible = (text: string): string => text === '' || /\S/.test(text) ? text : text.includes('\n') ? '↵' : '␣'

const plain = (content: Fragment): string => content.textBetween(0, content.size, '\n', nameOf)

/** What stands for something that is not text. */
function nameOf({ type, attrs }: Node): string {
  switch (type.name) {
    case 'hardBreak': return '\n'
    case 'horizontalRule': return '———'
    case 'footnoteReference': return `[^${attrs.label as string}]`
    case 'image': return (attrs.alt as string | null) || ((attrs.src as string | null) ?? '').replace(/^.*\/(?=.)/, '')
    default: return ''
  }
}

function linesOf(node: Node): string[] {
  if (node.type.spec.tableRole === 'row') return [node.children.map(cell => plain(cell.content)).join(' | ')]
  if (node.isTextblock) return plain(node.content).split('\n')
  return node.isLeaf ? [nameOf(node)] : node.children.flatMap(linesOf)
}

const lengthOf = ({ from, to }: Range): number => to - from

/** A change that is shown already keeps its id, and with it its place in a list and what is drawn for it. */
function hunksOf(found: readonly Difference[], known: readonly Hunk[], doc: Node): Hunk[] {
  const shown = new Map(known.map(hunk => [`${hunk.kind} ${hunk.change.from} ${hunk.change.to}`, hunk]))
  const headings = placesIn(doc, 0).filter(({ node }) => node.type.name === 'heading')
  let above = -1
  return found.map(({ kind, from, to, was, restyled }) => {
    while (headings[above + 1] !== undefined && headings[above + 1]!.from < from) above += 1
    const heading = headings[above] && short(plain(headings[above]!.node.content))
    const old = shown.get(`${kind} ${from} ${to}`)
    const same = old?.was.eq(was) === true ? old : undefined
    const change: TextChange = {
      id: same?.change.id ?? `change-${count += 1}`,
      from,
      to,
      ...textsOf({ kind, was }, { from, to }, doc),
      ...restyled && { restyled },
      ...heading !== undefined && { heading },
    }
    return same !== undefined && isSameChange(same.change, change) ? same : { change, kind, was }
  })
}

const isSameChange = (a: TextChange, b: TextChange): boolean =>
  (['id', 'from', 'to', 'removed', 'added', 'restyled', 'heading'] as const).every(name => a[name] === b[name])

interface Place extends Range {
  readonly node: Node
}

function placesIn(parent: Node, start: number): Place[] {
  const places: Place[] = []
  parent.forEach((node, offset) => { places.push({ node, from: start + offset, to: start + offset + node.nodeSize }) })
  return places
}

/** Every difference between two documents, so that putting all of them back gives the first one. */
function differencesOf(before: Node, doc: Node): Difference[] {
  // Empty lines between blocks are not in the file, so neither side has changed them.
  const was = before.children.filter(node => !isBlank(node))
  const now = placesIn(doc, 0).filter(({ node }) => !isBlank(node))
  const comparison = new Comparison()
  // A document cannot be without any block.
  if (was.length > 0 && now.length > 0) comparison.compareBlocks(was, now, 0)
  else if (was.length + now.length > 0) comparison.add('blocks', { from: 0, to: doc.content.size }, before.content, false)
  return comparison.found
}

/** How much text is looked at to find out which block was which, about 50 ms. Beyond that they are taken in order. */
const MOST = 8_000_000
/** How many pairs of blocks are weighed against each other, and how far ahead is looked where there are more. */
const PAIRS = 250_000
const AHEAD = 6
/** How much of a long text says whether it is like another one. */
const SAMPLE = 20_000
/** How many differences are told apart between two lists, and between two texts. More is one change. */
const MANY = 3000
const SOME = 800

/**
 * Goes through two documents block by block. Blocks that are the same or alike are compared further, and the rest was
 * removed or added as a whole. So every change is within one parent that both have, and fits there on its own.
 */
class Comparison {
  readonly found: Difference[] = []
  #left = MOST

  add(kind: Difference['kind'], { from, to }: Range, was: Fragment, restyled: boolean): void {
    this.found.push({ kind, from, to, was, restyled })
  }

  /** @param start - where the content of their parent starts. */
  compareBlocks(was: readonly Node[], now: readonly Place[], start: number): void {
    const origin = this.#originOf(was, now.map(({ node }) => node))
    let [before, last] = [-1, -1]
    for (let at = 0; at <= now.length; at += 1) {
      const from = at === now.length ? was.length : origin[at]!
      if (from === -1) continue
      const added = now.slice(last + 1, at)
      const removed = was.slice(before + 1, from)
      if (added.length + removed.length > 0) {
        const place = added[0]?.from ?? now[last]?.to ?? start
        this.add('blocks', { from: place, to: added.at(-1)?.to ?? place }, Fragment.from(removed), isSameText(removed, added.map(({ node }) => node)))
      }
      if (at < now.length) this.#compare(was[from]!, now[at]!)
      ;[before, last] = [from, at]
    }
  }

  #compare(was: Node, place: Place): void {
    const { node: now, from } = place
    if (was.eq(now)) return
    // Another column is one change, and not one in each row.
    if (now.type.spec.tableRole === 'table' && !isSameRow(was.firstChild!, now.firstChild!)) {
      this.add('blocks', place, Fragment.from(was), isSameText([was], [now]))
      return
    }
    if (!was.sameMarkup(now)) this.add('attributes', place, Fragment.from(was), true)
    if (now.isTextblock) this.#compareText(was, now, from + 1)
    // Rows have the same columns here, and each cell one paragraph.
    else if (/row|cell/.test(String(now.type.spec.tableRole))) placesIn(now, from + 1).forEach((child, at) => { this.#compare(was.child(at), child) })
    else this.compareBlocks(was.children, placesIn(now, from + 1), from + 1)
  }

  #compareText(was: Node, now: Node, start: number): void {
    for (const { fromA, toA, fromB, toB } of spansIn(was, now)) {
      const [removed, added] = [was.content.cut(fromA, toA), now.content.cut(fromB, toB)]
      this.add('text', { from: start + fromB, to: start + toB }, removed, isSameText(removed.content, added.content))
    }
  }

  /** For each block of `now` the index of the one it was, or -1. */
  #originOf(was: readonly Node[], now: readonly Node[]): Int32Array {
    const origin = commonOf(...numbered(was, now), MANY)
    let [before, last] = [-1, -1]
    for (let at = 0; at <= now.length; at += 1) {
      const from = at === now.length ? was.length : origin[at]!
      if (from === -1) continue
      if (from - before > 1 && at - last > 1) this.#pair(was, now, { from: before + 1, to: from }, { from: last + 1, to: at }, origin)
      ;[before, last] = [from, at]
    }
    return origin
  }

  /** Pair the blocks that are alike, where none are the same. The pairs are in order, and keep the most text. */
  #pair(was: readonly Node[], now: readonly Node[], old: Range, fresh: Range, origin: Int32Array): void {
    const [height, width] = [old.to - old.from, fresh.to - fresh.from]
    const olds = was.slice(old.from, old.to).map(pairsIn)
    const news = now.slice(fresh.from, fresh.to).map(pairsIn)
    const sizeOf = (items: readonly Uint32Array[]): number => items.reduce((size, { length }) => size + length, 0)
    const work = sizeOf(olds) * width + sizeOf(news) * height
    const likeness = (row: number, column: number): number => likenessOf(was[old.from + row]!, now[fresh.from + column]!, olds[row]!, news[column]!)
    if (work > this.#left || height * width > PAIRS) {
      for (let row = 0, next = 0; row < height; row += 1) {
        let column = next
        while (column < Math.min(width, next + AHEAD) && likeness(row, column) === 0) column += 1
        if (column >= Math.min(width, next + AHEAD)) continue
        origin[fresh.from + column] = old.from + row
        next = column + 1
      }
      return
    }
    this.#left -= work
    /** What each two have in common, and the most that those from each two on can keep. */
    const [shared, kept] = [new Int32Array(height * (width + 1)), new Int32Array((height + 1) * (width + 1))]
    for (let row = height - 1; row >= 0; row -= 1) {
      for (let column = width - 1; column >= 0; column -= 1) {
        const at = row * (width + 1) + column
        shared[at] = likeness(row, column)
        kept[at] = Math.max(kept[at + 1]!, kept[at + width + 1]!, shared[at]! > 0 ? shared[at]! + kept[at + width + 2]! : 0)
      }
    }
    for (let row = 0, column = 0; row < height && column < width;) {
      const at = row * (width + 1) + column
      if (shared[at]! > 0 && kept[at] === shared[at]! + kept[at + width + 2]!) origin[fresh.from + column++] = old.from + row++
      else if (kept[at] === kept[at + 1]) column += 1
      else row += 1
    }
  }
}

/** Whether two rows of a table have the same columns. */
const isSameRow = (a: Node, b: Node): boolean => a.childCount === b.childCount && a.children.every((cell, at) => cell.sameMarkup(b.child(at)))

/** Whether two parts of a document say the same, and only look different. */
function isSameText(a: readonly Node[], b: readonly Node[]): boolean {
  const [was, now] = [a, b].map(nodes => Fragment.from(nodes).textBetween(0, Fragment.from(nodes).size, undefined, exactly).replace(/\s+/g, ''))
  return was !== '' && was === now
}

/** Every two letters that stand side by side in a block, sorted. */
function pairsIn(node: Node): Uint32Array {
  const text = `\n${node.textContent.slice(0, SAMPLE)}\n`
  return Uint32Array.from({ length: text.length - 1 }, (_, at) => (text.charCodeAt(at) << 16 | text.charCodeAt(at + 1)) >>> 0).sort()
}

/** How much two blocks have in common; nothing when one is more likely another one that took the place of the other. */
function likenessOf(was: Node, now: Node, a: Uint32Array, b: Uint32Array): number {
  if (was.type !== now.type || now.isLeaf || now.type.spec.tableRole === 'row' && !isSameRow(was, now)) return 0
  let shared = 0
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) { shared += 1; i += 1; j += 1 } else if (a[i]! < b[j]!) i += 1
    else j += 1
  }
  const [less, more] = [Math.min(a.length, b.length), Math.max(a.length, b.length)]
  // Of a list or a table any part can be the same one, and so can a paragraph that has only got longer.
  const isAlike = isOneText(was) || isOneText(now)
    ? shared * 2 >= (less + more) * 0.4 || less > 4 && shared >= less * 0.8
    : shared * 2 >= (less + more) * 0.15
  return isAlike ? shared * 2 + 1 : 0
}

const isOneText = (node: Node): boolean => node.isTextblock ? node.type.spec.code !== true : node.childCount === 1 && isOneText(node.firstChild!)

/** Blocks as numbers, the same one for the same block. */
function numbered(was: readonly Node[], now: readonly Node[]): [Int32Array, Int32Array] {
  let start = 0
  while (start < was.length && start < now.length && was[start]!.eq(now[start]!)) start += 1
  let end = 0
  while (end < was.length - start && end < now.length - start && was.at(-1 - end)!.eq(now.at(-1 - end)!)) end += 1
  const known = new Map<string, { readonly node: Node; readonly number: number }[]>()
  let next = start + end
  const numberOf = (node: Node): number => {
    const name = `${node.type.name} ${node.nodeSize} ${node.textContent}`
    const same = known.get(name) ?? []
    let found = same.find(item => item.node.eq(node))
    if (found === undefined) known.set(name, [...same, found = { node, number: next += 1 }])
    return found.number
  }
  // Those at both ends need no closer look, which is most of a long document.
  const numbers = (nodes: readonly Node[]): Int32Array => Int32Array.from(nodes, (node, at) => at < start ? at : at >= nodes.length - end ? start + nodes.length - 1 - at : numberOf(node))
  return [numbers(was), numbers(now)]
}

/**
 * Longest common subsequence after Myers, which is fast where little differs: for each item of `now` the index of the
 * one in `was`, or -1. With more than `most` differences, only what both start and end with is found.
 */
function commonOf(was: Int32Array, now: Int32Array, most: number): Int32Array {
  const origin = new Int32Array(now.length).fill(-1)
  let start = 0
  while (start < was.length && start < now.length && was[start] === now[start]) origin[start] = start++
  let [endA, endB] = [was.length, now.length]
  while (endA > start && endB > start && was[endA - 1] === now[endB - 1]) origin[--endB] = --endA
  const [width, height] = [endA - start, endB - start]
  if (width === 0 || height === 0) return origin

  /** How far each diagonal gets with as many differences, and how far it got with each number before. */
  const middle = Math.min(most, width + height) + 1
  const reach = new Int32Array(middle * 2 + 1).fill(NOWHERE)
  const rounds: Int32Array[] = []
  /** Where the next difference leads to on a diagonal: one item more of `was` or of `now` is passed over. */
  const stepTo = (diagonal: number, from: (diagonal: number) => number): number => {
    const [right, down] = [from(diagonal - 1) + 1, from(diagonal + 1)]
    return Math.max(right <= width ? right : NOWHERE, down - diagonal <= height ? down : NOWHERE)
  }
  for (let round = 0; round < middle; round += 1) {
    for (let diagonal = -round; diagonal <= round; diagonal += 2) {
      let x = round === 0 ? 0 : stepTo(diagonal, near => reach[middle + near]!)
      if (x < 0) { reach[middle + diagonal] = NOWHERE; continue }
      while (x < width && x - diagonal < height && was[start + x] === now[start + x - diagonal]) x += 1
      reach[middle + diagonal] = x
      if (x < width || x - diagonal < height) continue
      for (let back = round; ; back -= 1) {
        const before = rounds[back - 1]
        const from = before === undefined ? 0 : stepTo(diagonal, near => before[near + back] ?? NOWHERE)
        for (; x > from; x -= 1) origin[start + x - 1 - diagonal] = start + x - 1
        if (before === undefined) return origin
        const right = (before[diagonal - 1 + back] ?? NOWHERE) + 1
        const isRight = right === from && right <= width
        if (isRight) x -= 1
        diagonal += isRight ? -1 : 1
      }
    }
    rounds.push(reach.slice(middle - round - 1, middle + round + 2))
  }
  return origin
}
/** Below anything that a step can make valid again. */
const NOWHERE = -1_000_000_000

/** A part of one text that has another one in its place, in letters. */
interface Span {
  readonly fromA: number
  readonly toA: number
  readonly fromB: number
  readonly toB: number
}

/** Scripts without spaces between words. Each letter of them can be another word. */
const DENSE = String.raw`\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}`
const LETTER = String.raw`(?:(?![${DENSE}])[\p{L}\p{M}\p{N}_])`
/** Words, also such as `0.2.1`, `plan.md` and `it's`, spaces, and single signs with what belongs to them. */
const WORDS = new RegExp(String.raw`\uFFFC|${LETTER}+(?:(?:[.'’]|(?<=\p{N})[,:](?=\p{N}))${LETTER}+)*|\n|[^\S\n]+|[^](?:\p{M}|\p{Emoji_Modifier}|\u200D[^])*`, 'gu')
const LINES = /[^\n]*\n|[^\n]+/g
const DENSE_LETTER = new RegExp(`^[${DENSE}]$`, 'u')
const SPACED = new RegExp(`${LETTER}$`, 'u')
const SPACED_START = new RegExp(`^${LETTER}`, 'u')

/** The text of a paragraph, with one letter for each position in it, and what is there where the letter says nothing. */
interface Line {
  readonly text: string
  readonly others: ReadonlyMap<number, string>
}

function lineOf(node: Node): Line {
  const others = new Map<number, string>()
  node.forEach((child, offset) => { if (!child.isText) others.set(offset, exactly(child)) })
  return { text: node.textBetween(0, node.content.size, undefined, '\uFFFC'), others }
}

/** Something that is not text, so that no two different ones are taken for the same. */
const exactly = ({ type, attrs }: Node): string => `${type.name} ${JSON.stringify(attrs)}`

/** Where two versions of a paragraph differ, as a person would say it: in words, and not in every letter they do not share. */
function spansIn(was: Node, now: Node): readonly Span[] {
  const [a, b] = [lineOf(was), lineOf(now)]
  const isCode = now.type.spec.code === true
  const all = { fromA: 0, toA: a.text.length, fromB: 0, toB: b.text.length }
  // Code changes by lines, and those may be many.
  const texts = isCode ? spansOf(a, b, all, LINES).flatMap(line => refined(a, b, line)) : wholeSpans(joined(spansOf(a, b, all, WORDS).map(span => slid(a, b, span)), a.text, b.text), a.text, b.text)
  if (isCode) return texts
  if ([was, now].every(node => node.children.every(({ marks }) => marks.length === 0))) return fewer(texts, a.text, b.text)
  const spans: Span[] = []
  let [fromA, fromB] = [0, 0]
  for (const span of [...texts, { fromA: all.toA, toA: all.toA, fromB: all.toB, toB: all.toB }]) {
    spans.push(...restyledIn(was, now, a.text, { fromA, toA: span.fromA, fromB, toB: span.fromB }))
    if (span.toA > span.fromA || span.toB > span.fromB) spans.push(span)
    ;[fromA, fromB] = [span.toA, span.toB]
  }
  return fewer(spans, a.text, b.text)
}

/** The words within lines of code, unless the lines are others altogether. */
function refined(a: Line, b: Line, line: Span): Span[] {
  if (line.fromA === line.toA || line.fromB === line.toB || sizeOf(line) > SAMPLE) return [line]
  return joined(spansOf(a, b, line, WORDS).map(span => slid(a, b, span)), a.text, b.text, true)
}

function spansOf(a: Line, b: Line, within: Span, pattern: RegExp): Span[] {
  const numbers = new Map<string, number>()
  const cutUp = ({ text, others }: Line, from: number, to: number): { readonly ids: Int32Array; readonly starts: readonly number[] } => {
    const [ids, starts]: [number[], number[]] = [[], []]
    for (const { 0: word, index } of text.slice(from, to).matchAll(pattern)) {
      const name = others.get(from + index) ?? word
      if (!numbers.has(name)) numbers.set(name, numbers.size)
      ids.push(numbers.get(name)!)
      starts.push(from + index)
    }
    return { ids: Int32Array.from(ids), starts: [...starts, to] }
  }
  const [was, now] = [cutUp(a, within.fromA, within.toA), cutUp(b, within.fromB, within.toB)]
  const origin = commonOf(was.ids, now.ids, SOME)
  const spans: Span[] = []
  let [before, last] = [-1, -1]
  for (let at = 0; at <= origin.length; at += 1) {
    const from = at === origin.length ? was.ids.length : origin[at]!
    if (from === -1) continue
    if (from - before > 1 || at - last > 1) spans.push({ fromA: was.starts[before + 1]!, toA: was.starts[from]!, fromB: now.starts[last + 1]!, toB: now.starts[at]! })
    ;[before, last] = [from, at]
  }
  return spans
}

/** How much a part of a text says: a word as much as two Chinese characters, a sign as much as one, and spaces nothing. */
function weightOf(text: string): number {
  let weight = 0
  for (const [word] of text.matchAll(WORDS)) weight += SPACED.test(word) ? 2 : /\s/.test(word) ? 0 : 1
  return weight
}

const sizeOf = ({ fromA, toA, fromB, toB }: Span): number => Math.max(toA - fromA, toB - fromB)

/**
 * Between "a。" and "b。" new text "c。" can also be "。c". Of all places that say the same, take one where a line or a
 * sentence starts, or at least a word.
 */
function slid(a: Line, b: Line, span: Span): Span {
  const isAdded = span.fromA === span.toA
  if (!isAdded && span.fromB !== span.toB) return span
  const { text } = isAdded ? b : a
  const [from, to] = isAdded ? [span.fromB, span.toB] : [span.fromA, span.toA]
  let best = 0
  let most = startAt(text, from)
  for (const step of [-1, 1]) {
    for (let by = 0; Math.abs(by) < SHORT;) {
      const [one, other] = step === -1 ? [text[from + by - 1], text[to + by - 1]] : [text[from + by], text[to + by]]
      if (one === undefined || one !== other || one === '\uFFFC') break
      by += step
      const score = startAt(text, from + by)
      if (score > most) [best, most] = [by, score]
    }
  }
  return { fromA: span.fromA + best, toA: span.toA + best, fromB: span.fromB + best, toB: span.toB + best }
}

/** How likely something starts at a place in a text. */
function startAt(text: string, at: number): number {
  const before = text.slice(Math.max(0, at - 4), at)
  const isSpace = /^\s/.test(text.slice(at, at + 1))
  if (SPACED.test(before) && SPACED_START.test(text.slice(at)) || /^[\uDC00-\uDFFF]/.test(text.slice(at, at + 1))) return -1
  if (/(?:^|\n)$/.test(before) && at === before.length || before.endsWith('\n')) return 8
  const score = /[。！？；.!?;…]["'”’」』）)]?\s*$/.test(before) ? 6 : /[，、：,:]\s*$/.test(before) ? 4 : /\s$/.test(before) ? 2 : 1
  return isSpace ? score - 1 : score
}

/** Join changes with so little between them that it is the same by chance: from "今天发布" to "明天上线" nobody would say that 天 has stayed. */
function joined(spans: readonly Span[], was: string, now: string, isCode = false): Span[] {
  const weigh = ({ fromA, toA, fromB, toB }: Span): number => Math.max(weightOf(was.slice(fromA, toA)), weightOf(now.slice(fromB, toB)))
  const out: { readonly span: Span; readonly weight: number }[] = []
  for (let span of spans) {
    let weight = weigh(span)
    for (let last = out.at(-1); last !== undefined; last = out.at(-1)) {
      const between = was.slice(last.span.toA, span.fromA)
      const isChance = DENSE_LETTER.test(between) || weightOf(between) < Math.min(last.weight, weight)
      if (!isChance || isCode && between.includes('\n')) break
      span = { ...last.span, toA: span.toA, toB: span.toB }
      weight = weigh(span)
      out.pop()
    }
    out.push({ span, weight })
  }
  return out.map(({ span }) => span)
}

/** A text with changes all over it, and little that has stayed, was written anew. */
function wholeSpans(spans: readonly Span[], was: string, now: string): readonly Span[] {
  const [first, last] = [spans[0], spans.at(-1)]
  if (spans.length < 3) return spans
  const changed = spans.reduce((weight, { fromA, toA, fromB, toB }) => weight + Math.max(weightOf(was.slice(fromA, toA)), weightOf(now.slice(fromB, toB))), 0)
  const kept = spans.slice(1).reduce((weight, { fromA }, at) => weight + weightOf(was.slice(spans[at]!.toA, fromA)), 0)
  return kept * 2 < changed ? [{ ...first!, toA: last!.toA, toB: last!.toB }] : spans
}

/** The words in a part that says the same in both which have other marks, such as bold. */
function restyledIn(was: Node, now: Node, text: string, { fromA, toA, fromB, toB }: Span): Span[] {
  const isSame = (from: number, to: number): boolean => was.content.cut(from, to).eq(now.content.cut(from - fromA + fromB, to - fromA + fromB))
  if (fromA === toA || toB - fromB !== toA - fromA || isSame(fromA, toA)) return []
  const spans: Span[] = []
  let isOpen = false
  for (const { 0: word, index } of text.slice(fromA, toA).matchAll(WORDS)) {
    const from = fromA + index
    const to = from + word.length
    if (isSame(from, to)) { isOpen &&= !/\S/.test(word); continue }
    const span = { fromA: from, toA: to, fromB: from - fromA + fromB, toB: to - fromA + fromB }
    const last = spans.at(-1)
    if (isOpen) spans.splice(-1, 1, { ...last!, toA: span.toA, toB: span.toB })
    else spans.push(span)
    isOpen = true
  }
  return spans
}

/** A paragraph that was wrapped anew, or got the same marks in many places, has one change of its form and not one for each line. */
function fewer(spans: readonly Span[], was: string, now: string): Span[] {
  const isForm = ({ fromA, toA, fromB, toB }: Span): boolean => was.slice(fromA, toA).replace(/\s+/g, '') === now.slice(fromB, toB).replace(/\s+/g, '')
  if (spans.filter(isForm).length <= 3) return [...spans]
  const out: Span[] = []
  for (const span of spans) {
    const last = out.at(-1)
    if (last !== undefined && isForm(last) && isForm(span)) out.splice(-1, 1, { ...last, toA: span.toA, toB: span.toB })
    else out.push(span)
  }
  return out
}
