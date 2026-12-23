/**
 * Turns a note's Markdown into an editor document and back. A block nobody touched is saved as the exact bytes
 * it was read from; only edited blocks go through Tiptap's serializer. The agent edits notes by matching their
 * text, so opening and saving a note must not reword the rest of it.
 */
import { getSchema, type JSONContent } from '@tiptap/core'
import { MarkdownManager } from '@tiptap/markdown'
import type { Node, Schema } from '@tiptap/pm/model'
import { Marked, type Token } from 'marked'
import { frontmatterOf, keepLines, longestCommon } from './lines.ts'
import { MarkedText, SIGNED } from './marks.ts'
import { BareAddress, SOURCE, noteExtensions } from './schema.ts'

/** One top-level block as it was read. */
interface Block {
  /** Its text in the file, without the line break that ends it. */
  readonly raw: string
  /** Everything between it and the next block, or the end of the file. */
  readonly gap: string
  /** The nodes the editor shows it as. */
  readonly nodes: readonly Node[]
}

/** A stretch of the text being saved. `block` is the block it came from; `exact` means its bytes are the original ones. */
interface Piece {
  readonly text: string
  readonly block?: number
  readonly exact: boolean
  readonly sameKind: boolean
}

const manager = new MarkdownManager({ extensions: [...noteExtensions, BareAddress] })
/** For use without an editor. An open editor has a schema of its own, and nodes of two schemas never match. */
const defaultSchema: Schema = getSchema(noteExtensions)
/** An independent reader, to notice when Tiptap's reading of a block loses something. */
const reader = new Marked()

export class NoteMarkdown {
  readonly doc: Node
  readonly #text: string
  readonly #lead: string
  readonly #blocks: readonly Block[]
  /** Link definitions of the whole note; a block that uses one cannot be read without it. */
  readonly #definitions: string
  #saved: { readonly doc: Node; readonly text: string } | undefined

  constructor(text: string, schema: Schema = defaultSchema) {
    this.#text = text
    const { lead, blocks, definitions } = read(text, schema)
    this.#lead = lead
    this.#blocks = blocks
    this.#definitions = definitions
    const nodes = blocks.flatMap(block => block.nodes)
    // An empty note starts with its title, like a new note does everywhere else.
    this.doc = schema.node('doc', null, nodes.length > 0 ? nodes : [schema.node('heading', { level: 1 })])
  }

  /** The Markdown of an edited {@link doc}. */
  save(doc: Node): string {
    if (this.#saved?.doc.eq(doc) !== true) this.#saved = { doc, text: this.#write(doc) }
    return this.#saved.text
  }

  #write(doc: Node): string {
    const pieces = this.#pieces(doc)
    if (pieces.length === this.#blocks.length && pieces.every((piece, at) => piece.exact && piece.block === at)) return this.#text
    if (pieces.length === 0) return ''

    const newline = this.#text.includes('\r\n') ? '\r\n' : '\n'
    let out = pieces[0]!.block === 0 ? this.#lead : /^\uFEFF?/.exec(this.#lead)![0]
    pieces.forEach((piece, at) => {
      out += piece.exact ? piece.text : piece.text.replaceAll('\n', newline)
      const next = pieces[at + 1]
      if (next === undefined) out += this.#blocks.at(-1)?.gap ?? newline
      else out += this.#gapBetween(piece, next) ?? newline + newline
    })
    // A rule on the first line must not be read as the start of frontmatter next time.
    const first = doc.firstChild
    return first?.type.name === 'horizontalRule' && frontmatterOf(out.replaceAll('\r\n', '\n')) !== '' ? out.replace('---', '***') : out
  }

  /** The original space between two pieces that were neighbours, unless they would now run into each other. */
  #gapBetween(piece: Piece, next: Piece): string | undefined {
    if (piece.block === undefined || next.block !== piece.block + 1) return undefined
    const { gap } = this.#blocks[piece.block]!
    return /\n[ \t]*\r?\n/.test(gap) || (piece.sameKind && next.sameKind) ? gap : undefined
  }

  #pieces(doc: Node): Piece[] {
    const nodes = children(doc)
    const before = this.#blocks.flatMap((block, index) => block.nodes.map((node, offset) => ({ node, index, offset })))
    const origin = align(before.map(item => item.node), nodes)
    const pieces: (Piece | Node)[] = []
    for (let at = 0; at < nodes.length;) {
      const from = origin[at]
      const start = from === undefined ? undefined : before[from]!
      const size = start === undefined ? 0 : this.#blocks[start.index]!.nodes.length
      // A block of several nodes is untouched only when all of them are still there, in order.
      if (start?.offset === 0 && Array.from({ length: size }, (_, step) => origin[at + step] === from! + step).every(Boolean)) {
        pieces.push({ text: this.#blocks[start.index]!.raw, block: start.index, exact: true, sameKind: true })
        at += size
      } else {
        if (!isBlank(nodes[at]!)) pieces.push(nodes[at]!)
        at += 1
      }
    }
    return this.#rewrite(pieces)
  }

  /** Write the edited nodes, each against the block it most likely was. */
  #rewrite(pieces: readonly (Piece | Node)[]): Piece[] {
    const out: Piece[] = []
    for (let at = 0; at < pieces.length;) {
      const piece = pieces[at]!
      if (isPiece(piece)) { out.push(piece); at += 1; continue }
      let end = at
      while (end < pieces.length && !isPiece(pieces[end]!)) end += 1
      const edited = pieces.slice(at, end) as Node[]
      const next = pieces[end]
      const low = (out.at(-1)?.block ?? -1) + 1
      const high = next !== undefined && isPiece(next) ? next.block! : this.#blocks.length
      const candidates = Array.from({ length: Math.max(0, high - low) }, (_, step) => low + step)
      const inOrder = edited.length === candidates.length
      for (const [step, node] of edited.entries()) {
        const block = inOrder ? candidates[step] : this.#closest(node, candidates)
        // Later nodes come from later blocks, or from the same one when it is shown as several nodes.
        if (block !== undefined && !inOrder) candidates.splice(0, candidates.indexOf(block) + (this.#blocks[block]!.nodes.length > 1 ? 0 : 1))
        const text = this.#serialize(node, block === undefined ? '' : this.#blocks[block]!.raw.replaceAll('\r\n', '\n'))
        const was = block === undefined ? undefined : this.#blocks[block]!.nodes
        out.push({ text, exact: false, sameKind: was?.length === 1 && was[0]!.type === node.type, ...block === undefined ? {} : { block } })
      }
      at = end
    }
    return out
  }

  #closest(node: Node, candidates: readonly number[]): number | undefined {
    let best: number | undefined
    let score = 0
    for (const candidate of candidates) {
      for (const was of this.#blocks[candidate]!.nodes) {
        const shared = was.type === node.type ? overlap(was.textContent, node.textContent) : 0
        if (shared > score) { best = candidate; score = shared }
      }
    }
    return best
  }

  #serialize(node: Node, source: string): string {
    if (node.type.name === SOURCE) return node.textContent
    const saved = serialize([node])
    const meaning = this.#meaning(saved)
    return keepLines(source, saved, candidate => this.#meaning(candidate) === meaning)
  }

  #meaning(text: string): string {
    // Text that would be read as HTML next time is not the same text.
    if (reader.lexer(text).some(hasHtml)) return text
    const whole = text + this.#definitions
    // `**[a](b)**` and `[**a**](b)` differ only in the order of the marks.
    return readsAs(whole) + JSON.stringify(manager.parse(whole).content, (key, value: unknown) =>
      key === 'marks' && Array.isArray(value) ? (value as { type: string }[]).toSorted((a, b) => a.type.localeCompare(b.type)) : value)
  }
}

/** Split a note into its top-level blocks. */
function read(text: string, schema: Schema): { lead: string; blocks: Block[]; definitions: string } {
  const bom = text.startsWith('\uFEFF') ? 1 : 0
  const plain = text.slice(bom).replace(/\r\n?/g, '\n')
  // Block positions are counted in lines, because `marked` rewrites parts of the text it hands back.
  const starts = [bom]
  for (const match of text.matchAll(/\r\n?|\n/g)) starts.push(match.index + match[0].length)
  const endOf = (line: number): number => line + 1 < starts.length ? starts[line + 1]! - (/\r?\n$|\r$/.exec(text.slice(starts[line], starts[line + 1]))?.[0].length ?? 0) : text.length

  const sourceNode = (source: string): Node => schema.node(SOURCE, null, source === '' ? [] : [schema.text(source)])
  const head = frontmatterOf(plain)
  const tokens = manager.instance.lexer(plain.slice(head.length))
  const definitions = tokens.filter(token => token.type === 'def' && !token.raw.startsWith('[^')).map(token => `\n\n${token.raw.trim()}`).join('')

  const lines = plain.split('\n')
  const spans: { first: number; last: number; nodes: Node[] }[] = []
  const add = (first: number, last: number, nodesOf: (source: string) => Node[]): void => {
    const source = lines.slice(first, last + 1).join('\n')
    const nodes = nodesOf(source)
    const previous = spans.at(-1)
    // Source blocks with no blank line between them are one block to a person, such as a list of link definitions.
    if (previous?.last === first - 1 && isSource(previous.nodes) && isSource(nodes) && first > headLines) {
      previous.last = last
      previous.nodes = [sourceNode(`${previous.nodes[0]!.textContent}\n${source}`)]
    } else spans.push({ first, last, nodes })
  }

  const headLines = head.split('\n').length - 1
  if (head !== '') add(0, head.trimEnd().split('\n').length - 1, source => [sourceNode(source)])
  let line = headLines
  /** Lines the lexer left out, such as the second definition of a link, are still the author's. */
  const skipTo = (until: number): void => {
    while (line < until && lines[line]!.trim() === '') line += 1
    let last = until - 1
    while (last >= line && lines[last]!.trim() === '') last -= 1
    if (last >= line) add(line, last, source => [sourceNode(source)])
    line = until
  }
  for (const token of tokens) {
    const written = token.raw.replace(/^\n+|\n+$/g, '').split('\n')
    if (token.type === 'space' || written.join('').trim() === '') continue
    const found = lines.findIndex((text, at) => at >= line && sameLine(text, written[0]!))
    if (found === -1) continue
    skipTo(found)
    add(found, found + written.length - 1, source => richNodes(token, source, definitions, schema) ?? [sourceNode(source)])
    line = found + written.length
  }
  skipTo(lines.length)

  return {
    lead: text.slice(0, spans.length === 0 ? text.length : starts[spans[0]!.first]),
    blocks: spans.map(({ first, last, nodes }, at) => ({
      raw: text.slice(starts[first], endOf(last)),
      gap: text.slice(endOf(last), at + 1 < spans.length ? starts[spans[at + 1]!.first] : text.length),
      nodes,
    })),
    definitions,
  }
}

/** Whether a line of the note is this line of a token; the lexer escapes `|` inside code in tables. */
function sameLine(text: string, written: string): boolean {
  return text === written || text.replaceAll('\\', '') === written.replaceAll('\\', '')
}

/** The editor's nodes for one block, or undefined when they could not say everything the block says. */
function richNodes(token: Token, source: string, definitions: string, schema: Schema): Node[] | undefined {
  if (token.type === 'def' || hasHtml(token)) return undefined
  try {
    const nodes = (manager.parse(source + definitions).content ?? []).map((json: JSONContent) => schema.nodeFromJSON(json))
    for (const node of nodes) node.check()
    return nodes.length > 0 && nodes.every(node => node.isBlock) && readsAs(source + definitions) === readsAs(serialize(nodes) + definitions) ? nodes : undefined
  } catch {
    return undefined
  }
}

/**
 * What an independent reader makes of a text: its blocks, and which marks each piece of it carries. Paragraph
 * tags only tell loose lists from tight ones, and `**[a](b)**` looks the same as `[**a**](b)`.
 */
function readsAs(text: string): string {
  const marks: string[] = []
  const pieces: { marks: string; text: string }[] = []
  let code = 0
  for (const part of reader.parse(text, { async: false }).split(/(<[^>]*>)/)) {
    const [, closing, name] = /^<(\/?)(\w+)/.exec(part) ?? []
    if (name === 'p') continue
    if (name === 'pre') code += closing ? -1 : 1
    if (code === 0 && /^(?:strong|em|del|a|code)$/.test(name ?? '')) {
      if (closing) marks.splice(marks.findLastIndex(mark => mark.startsWith(`<${name}`)), 1)
      else marks.push(part)
      continue
    }
    const piece = name !== undefined || code > 0 ? { marks: '', text: part } : { marks: [...marks].sort().join(''), text: part.replace(/\s+/g, ' ') }
    const last = pieces.at(-1)
    if (name === undefined && last !== undefined && !last.text.startsWith('<') && last.marks === piece.marks) last.text += piece.text
    else if (piece.text.trim() !== '' || code > 0) pieces.push(piece)
  }
  return JSON.stringify(pieces.map(({ marks, text }) => [marks, text.startsWith('<') || code > 0 ? text : text.trim()]))
}

function hasHtml(token: Token): boolean {
  let found = false
  reader.walkTokens([token], (inner) => { found ||= inner.type === 'html' && !/^<br\s*\/?>$/i.test(inner.raw.trim()) })
  return found
}

function serialize(nodes: readonly Node[]): string {
  return manager.serialize({ type: 'doc', content: nodes.map(node => writable(node.toJSON() as JSONContent)) }).replace(/^\n+|\n+$/g, '')
}

/** Leave out what Markdown has no way to write in a text, which is mostly marks beside the wrong characters. */
function writable(node: JSONContent): JSONContent {
  if (node.content === undefined || node.type === 'codeBlock' || node.type === SOURCE) return node
  if (!node.content.some(child => child.type === 'text')) return { ...node, content: node.content.map(writable) }
  const text = new MarkedText(node.content)
  const filled = (content: JSONContent[]): JSONContent => ({ ...node, content: content.map(asBareAddress) })
  const asIs = text.content()
  if (asIs.every(child => child.marks?.length === 0)) return filled(asIs)
  if (survives(asIs, text.content(SIGNED))) return filled(asIs)
  text.settle()
  const plain = text.content(SIGNED)
  // A few pile-ups of signs still read as something else. There the text matters more than its looks.
  return filled([text.content(), text.content(['italic'])].find(content => survives(content, plain)) ?? plain)
}

/** Whether a text reads the same once it is written: to the editor, and as far as its words go to anyone. */
function survives(content: JSONContent[], plain: JSONContent[]): boolean {
  const write = (content: JSONContent[]): string => manager.serialize({ type: 'doc', content: [{ type: 'paragraph', content: content.map(asBareAddress) }] })
  const wordsOf = (text: string): string => reader.parse(text, { async: false }).replace(/<\/?(?:strong|em|del)>/g, '')
  const written = write(content)
  const read = manager.parse(written).content ?? []
  return read.length === 1 && piecesOf(read[0]!.content ?? []) === piecesOf(content) && wordsOf(written) === wordsOf(write(plain))
}

/** A text as a value: each piece with its marks, whichever way they are nested. */
function piecesOf(content: JSONContent[]): string {
  return content.map(({ type, text, marks }) =>
    `${(marks ?? []).map(({ type, attrs }) => `<${type} ${attrs?.href ?? ''}>`).sort().join('')}${text?.replace(/\s+/g, ' ') ?? `<${type}>`}`).join('\n').trimEnd()
}

/** A link that shows its own address stays short, instead of `[https://a.b](https://a.b)`. */
function asBareAddress(node: JSONContent): JSONContent {
  const link = node.marks?.length === 1 && node.marks[0]!.type === 'link' ? node.marks[0]!.attrs : undefined
  return link !== undefined && link.href === node.text && link.title == null && /^https?:\/\/[^\s<>\\]+$/.test(node.text!) && !/&#?\w+;/.test(node.text!)
    ? { type: BareAddress.name, attrs: { href: node.text } }
    : node
}

/** For each node of `now`, the index in `before` of the node it is, if any. */
function align(before: readonly Node[], now: readonly Node[]): (number | undefined)[] {
  let start = 0
  while (start < before.length && start < now.length && before[start]!.eq(now[start]!)) start += 1
  let end = 0
  while (end < before.length - start && end < now.length - start && before.at(-1 - end)!.eq(now.at(-1 - end)!)) end += 1
  const middle = longestCommon(before.slice(start, before.length - end).map(keyOf), now.slice(start, now.length - end).map(keyOf))
  return now.map((_, at) => {
    if (at < start) return at
    if (at >= now.length - end) return before.length - now.length + at
    const found = middle[at - start]
    return found === undefined ? undefined : found + start
  })
}

const keys = new WeakMap<Node, string>()

function keyOf(node: Node): string {
  let key = keys.get(node)
  if (key === undefined) keys.set(node, key = JSON.stringify(node.toJSON()))
  return key
}

/** Length of the text two strings start and end with in common. */
function overlap(a: string, b: string): number {
  const most = Math.min(a.length, b.length)
  let start = 0
  while (start < most && a[start] === b[start]) start += 1
  let end = 0
  while (end < most - start && a.at(-1 - end) === b.at(-1 - end)) end += 1
  return start + end
}

/** Markdown has no empty paragraph or heading, so an empty line in the editor is not saved. */
function isBlank(node: Node): boolean {
  return node.isTextblock && node.type.name !== 'codeBlock' && node.textContent.trim() === '' && node.children.every(child => child.isText)
}

const children = (doc: Node): readonly Node[] => doc.children
const isPiece = (item: Piece | Node): item is Piece => 'exact' in item
const isSource = (nodes: readonly Node[]): boolean => nodes[0]?.type.name === SOURCE

/** The smallest run of blocks to replace in `doc` to show `after`, or undefined when it shows that already. */
export function changeBetween(doc: Node, after: readonly Node[]): { readonly from: number; readonly to: number; readonly blocks: readonly Node[] } | undefined {
  // Empty lines are not part of a note's text: neither one the user just made, nor the one Tiptap keeps at the end.
  const before: { readonly node: Node; readonly from: number; readonly to: number }[] = []
  doc.forEach((node, from) => { if (doc.childCount === 1 || !isBlank(node)) before.push({ node, from, to: from + node.nodeSize }) })
  const most = Math.min(before.length, after.length)
  let start = 0
  while (start < most && before[start]!.node.eq(after[start]!)) start += 1
  let end = 0
  while (end < most - start && before.at(-1 - end)!.node.eq(after.at(-1 - end)!)) end += 1
  if (start === before.length && start === after.length) return undefined
  const last = before.length - end - 1
  const from = start <= last ? before[start]!.from : before[start - 1]?.to ?? 0
  return { from, to: start <= last ? before[last]!.to : from, blocks: after.slice(start, after.length - end) }
}
