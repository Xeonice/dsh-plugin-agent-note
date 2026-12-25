/**
 * Colours the code in a document. The colours are decorations: the text, the document and what is copied from it know
 * nothing of them.
 */
import { Extension, type AnyExtension } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import type { Languages } from './languages.ts'
import { SOURCE } from '../markdown/schema.ts'

type Line = readonly { readonly text: string; readonly style: { readonly color?: string | undefined } }[]
/** dsh's highlighter for one language, once it has its grammar. */
export type Highlight = (code: string) => readonly Line[] | undefined

/** What has been read, by its text. */
type Pieces = ReadonlyMap<string, readonly Line[]>

/** Code in the document, and how far its colours are. */
interface Block {
  readonly node: Node
  readonly at: number
  readonly language: string | undefined
  readonly pieces: Pieces
  /** Whether it has the colours of the text it has now. Until then it keeps those it had. */
  readonly done: boolean
  /** Whether only the part of it near the screen has colours. */
  readonly isLong: boolean
}

interface Coloring {
  readonly highlights: ReadonlyMap<string, Highlight>
  readonly blocks: readonly Block[]
  /** The part of the document near the screen. */
  readonly near: Range
  readonly decorations: DecorationSet
}

interface Range { readonly from: number; readonly to: number }

/** How long reading may hold up the page at a time, in ms. */
const SLICE = 8
/** How long typing has to rest before code that takes longer is read, in ms. */
const PAUSE = 150
/** The most that is read between a key and its letter: 15 ms of TypeScript, which takes ten times as long as most. */
const SHORT = 2_000
/** The most that is read at once: 170 ms of TypeScript. */
const LONGEST = 20_000
/** The most colours one block has all at once. ProseMirror goes through all of them at each letter. */
const MANY = 1_500

const key = new PluginKey<Coloring>('codeColors')

/** The languages of the code in a document that can be coloured. */
export const languagesIn = (state: EditorState): string[] =>
  [...new Set(key.getState(state)?.blocks.flatMap(block => block.language ?? []))].sort()

export function setHighlight(view: EditorView, language: string, highlight: Highlight): void {
  view.dispatch(view.state.tr.setMeta(key, { language, highlight }))
}

export function codeColors(languages: Languages): AnyExtension {
  const languageOf = ({ type, attrs, textContent }: Node): string | undefined => {
    if (type.name === SOURCE) return textContent.startsWith('---\n') ? 'yaml' : /^\s*</.test(textContent) ? 'html' : 'markdown'
    const language = languages.of(attrs.language as string | null)
    return language === 'plain' ? undefined : language?.id
  }

  function apply(tr: Transaction, was: Coloring): Coloring {
    const news = tr.getMeta(key) as News | undefined
    if (!tr.docChanged && news === undefined) return was
    const highlights = news?.highlight === undefined ? was.highlights : new Map(was.highlights).set(news.language, news.highlight)
    const near = news?.near ?? { from: tr.mapping.map(was.near.from), to: tr.mapping.map(was.near.to) }
    const before = new Map(was.blocks.flatMap((block): [number, Block][] => {
      const { pos, deletedAfter } = tr.mapping.mapResult(block.at)
      return deletedAfter ? [] : [[pos, block]]
    }))
    let decorations = was.decorations.map(tr.mapping, tr.doc)
    const until = performance.now() + SLICE
    const blocks: Block[] = []
    tr.doc.descendants((node, at) => {
      if (node.type.spec.code !== true) return !node.isTextblock
      const old = before.get(at)
      const isNews = news?.highlight === undefined ? news?.near !== undefined && old?.isLong === true : news.language === old?.language
      if (old?.node === node && old.done && !isNews) {
        blocks.push({ ...old, at })
        return false
      }
      const language = languageOf(node)
      const pieces = old?.language === language ? old?.pieces ?? NOTHING : NOTHING
      const highlight = highlights.get(language ?? '')
      // Nothing is drawn again around a word that an input method is still writing.
      const mayRead = tr.getMeta('composition') === undefined && performance.now() < until
      const read = highlight === undefined ? { colors: [], end: node.content.size, pieces: NOTHING, done: true }
        : mayRead ? readCode(node.textContent, highlight, pieces, until, tr.docChanged ? SHORT : Infinity) : undefined
      const isLong = (read?.colors.length ?? 0) > MANY || (read?.done !== true && old?.isLong === true)
      if (read !== undefined) decorations = recolor(decorations, tr.doc, at + 1, isLong ? { ...read, colors: read.colors.filter(({ from, to }) => at + to > near.from && at + from < near.to) } : read)
      blocks.push({ node, at, language, pieces: read?.pieces ?? pieces, done: read?.done === true, isLong })
      return false
    })
    return { highlights, blocks, near, decorations }
  }

  return Extension.create({
    name: 'codeColors',
    addProseMirrorPlugins: () => [new Plugin<Coloring>({
      key,
      state: {
        init: (_config, state) => apply(state.tr.setMeta(key, {}), { highlights: new Map(), blocks: [], near: { from: 0, to: 0 }, decorations: DecorationSet.empty }),
        apply: (tr, was) => apply(tr, was),
      },
      props: { decorations: state => key.getState(state)?.decorations },
      view: (view) => {
        let timer: ReturnType<typeof setTimeout> | undefined
        const wait = (view: EditorView, ms: number): void => {
          clearTimeout(timer)
          timer = setTimeout(() => {
            timer = undefined
            if (view.composing) wait(view, PAUSE)
            else view.dispatch(view.state.tr.setMeta(key, {}))
          }, ms)
        }
        let frame = 0
        const look = (): void => {
          frame = 0
          const { blocks, near } = key.getState(view.state)!
          const shown = blocks.filter(block => block.isLong && isShown(view, block))
          if (shown.every(block => covers(view, near, block))) return
          const around = shown.map(block => screenOf(view, block))
          const next: News = { near: { from: Math.min(...around.map(({ from }) => from)), to: Math.max(...around.map(({ to }) => to)) } }
          view.dispatch(view.state.tr.setMeta(key, next))
        }
        const lookSoon = (): void => { frame ||= requestAnimationFrame(look) }
        // Whatever it is that scrolls around the document.
        document.addEventListener('scroll', lookSoon, { capture: true, passive: true })
        window.addEventListener('resize', lookSoon)
        return {
          update: (view, before) => {
            if (key.getState(view.state)!.blocks.some(block => block.isLong)) lookSoon()
            if (key.getState(view.state)!.blocks.every(block => block.done)) return
            if (view.state.doc !== before.doc) wait(view, PAUSE)
            else if (timer === undefined) wait(view, 0)
          },
          destroy: () => {
            clearTimeout(timer)
            cancelAnimationFrame(frame)
            document.removeEventListener('scroll', lookSoon, { capture: true })
            window.removeEventListener('resize', lookSoon)
          },
        }
      },
    })],
  })
}

/** What there is to say: a grammar has come, or the screen shows another part. Nothing means to go on reading. */
type News = { readonly language: string; readonly highlight: Highlight; readonly near?: never } | { readonly near?: Range; readonly highlight?: never }

function isShown(view: EditorView, { at }: Block): boolean {
  const { top, bottom } = (view.nodeDOM(at) as Element).getBoundingClientRect()
  return bottom > 0 && top < window.innerHeight
}

/** Whether all of a block that is on the screen is in this part of the document. */
function covers(view: EditorView, { from, to }: Range, { node, at }: Block): boolean {
  const [start, end] = [at + 1, at + 1 + node.content.size]
  return (from <= start || (from <= end && view.coordsAtPos(from).top <= 0)) && (to >= end || (to >= start && view.coordsAtPos(to).top >= window.innerHeight))
}

/** The part of a block that is on the screen or less than another screen away. */
function screenOf(view: EditorView, { node, at }: Block): Range {
  const starts = [0, ...[...node.textContent.matchAll(/\n/g)].map(match => match.index + 1)]
  const lineBelow = (y: number): number => {
    let [low, high] = [0, starts.length]
    while (low < high) {
      const middle = (low + high) >> 1
      if (view.coordsAtPos(at + 1 + starts[middle]!).top < y) low = middle + 1
      else high = middle
    }
    return low
  }
  return {
    from: at + 1 + (starts[lineBelow(-window.innerHeight) - 1] ?? 0),
    to: at + 1 + (starts[lineBelow(2 * window.innerHeight)] ?? node.content.size),
  }
}

const NOTHING: Pieces = new Map()

interface Reading {
  /** Where each colour starts and ends in the code. */
  readonly colors: readonly { readonly from: number; readonly to: number; readonly color: string }[]
  /** How far it got. */
  readonly end: number
  readonly pieces: Pieces
  readonly done: boolean
}

/**
 * The colours of `code`. dsh's highlighter always reads from the first line to the last, and a thousand lines of
 * TypeScript take it half a second. So it gets the code in pieces, cut where a line without indentation follows an
 * empty one, and a piece that has been read is `known` from then on: a letter costs only the piece it is in.
 *
 * A cut inside a comment or a long text would be wrong. There the lines after it have other colours when they are
 * read with what comes before than they have alone, and the piece goes on, each time by twice as much.
 */
export function readCode(code: string, highlight: Highlight, known: Pieces = NOTHING, until = Infinity, longest = Infinity): Reading {
  const pieces = new Map<string, readonly Line[]>()
  const colors: { from: number; to: number; color: string }[] = []
  let late = false
  /** Undefined when there is no time left. Something new is read each time, or it would never end. */
  const linesOf = (text: string): readonly Line[] | undefined => {
    let lines = pieces.get(text) ?? known.get(text)
    if (lines === undefined) {
      if (late || text.length > longest) return undefined
      lines = highlight(text) ?? []
      late = performance.now() > until
    }
    pieces.set(text, lines)
    return lines
  }

  const cuts = [...code.matchAll(/\n[ \t]*\n(?=\S)/g)].map(match => match.index + match[0].length)
  let from = 0
  while (from < code.length) {
    let cut = cuts.findIndex(at => at > from)
    let lines: readonly Line[] | undefined
    let to = from
    for (let step = 1; lines === undefined; step *= 2) {
      to = cut === -1 ? code.length : cuts[cut] ?? code.length
      if (to - from > LONGEST) {
        // Better a wrong colour or two after this than a page that stands still.
        to = code.lastIndexOf('\n', from + LONGEST) + 1
        if (to <= from) to = code.indexOf('\n', from) + 1 || code.length
        lines = linesOf(code.slice(from, to))
      } else if (to === code.length) lines = linesOf(code.slice(from))
      else {
        // One line would not do: the quotes that end a text look like those that start one.
        PROBE.lastIndex = to
        const next = PROBE.exec(code)![0]
        const both = linesOf(code.slice(from, to) + next)
        const alone = both && linesOf(next)
        if (alone !== undefined && !lookSame(both!.slice(-alone.length), alone)) { cut += step; continue }
        lines = alone && both!.slice(0, -alone.length)
      }
      if (lines === undefined) return { colors, end: from, pieces: new Map([...known, ...pieces]), done: false }
    }
    for (const line of lines) {
      let at = from
      for (const { text, style: { color } } of line) {
        const last = colors.at(-1)
        if (color !== undefined && color !== PLAIN && text.trim() !== '') {
          if (last?.color === color && code.slice(last.to, at).trim() === '' && !code.slice(last.to, at).includes('\n')) last.to = at + text.length
          else colors.push({ from: at, to: at + text.length, color })
        }
        at += text.length
      }
      // The highlighter leaves out what ends a line.
      from = code.indexOf('\n', at) + 1 || code.length
    }
    from = to
  }
  return { colors, end: code.length, pieces, done: true }
}

/** The colour of the code itself, which needs no decoration. */
const PLAIN = 'var(--shiki-foreground)'

/** A line, and the next one that says something. */
const PROBE = /[^\n]*(?:\n\s*[^\n]*)?/y

const lookSame = (a: readonly Line[], b: readonly Line[]): boolean => a.every((line, row) =>
  line.length === b[row]!.length && line.every(({ text, style }, at) => text === b[row]![at]!.text && style.color === b[row]![at]!.style.color))

/** Put the colours that were read in place of those there, and touch no others: most of a long text stays as it was. */
function recolor(decorations: DecorationSet, doc: Node, start: number, { colors, end }: Reading): DecorationSet {
  const old = decorations.find(start, start + end)
  const now = colors.map(({ from, to, color }) => Decoration.inline(start + from, start + to, { style: `color: ${color}` }, { color }))
  const isSame = (a: Decoration | undefined, b: Decoration | undefined): boolean =>
    a !== undefined && b !== undefined && a.from === b.from && a.to === b.to && a.spec.color === b.spec.color
  let first = 0
  while (isSame(old[first], now[first])) first += 1
  let last = 0
  while (last < Math.min(old.length, now.length) - first && isSame(old.at(-1 - last), now.at(-1 - last))) last += 1
  return decorations.remove(old.slice(first, old.length - last)).add(doc, now.slice(first, now.length - last))
}
