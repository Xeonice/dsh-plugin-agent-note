/**
 * Fits the marks of a text to what Markdown can write. It reads `**done.**next` and `**[a](b)**next` as plain
 * text, because a sign inside the mark touches a letter outside, and in Chinese no space comes to the rescue.
 * It also has no marks that cross.
 */
import type { JSONContent } from '@tiptap/core'

type Marks = NonNullable<JSONContent['marks']>
/** One character of a text, or one inline node. */
type Unit = JSONContent & { marks: Marks }
/** A stretch of units with the same mark. */
interface Run { readonly type: string; readonly from: number; readonly to: number }

/** Marks whose signs only work next to the right characters. */
export const SIGNED: readonly string[] = ['bold', 'italic', 'strike']
/** All marks, from the one written outermost to the innermost. */
const ORDER = ['link', ...SIGNED, 'code']
/** Both are written with `*`, and next to each other that is a single sign. */
const isStar = (type: string): boolean => type === 'bold' || type === 'italic'

export class MarkedText {
  readonly #units: Unit[]

  constructor(content: readonly JSONContent[]) {
    this.#units = content.flatMap((node): Unit[] => node.type === 'text'
      ? [...node.text!].map(text => ({ ...node, text, marks: node.marks ?? [] }))
      : [{ ...node, marks: node.marks ?? [] }])
    // No line of Markdown starts with a space.
    while (this.#isSpace(0)) this.#units.shift()
  }

  /** The text as nodes, without the marks of some types. */
  content(without: readonly string[] = []): JSONContent[] {
    const runs = ORDER.flatMap(type => this.#runs(type)).sort((a, b) => a.from - b.from || b.to - a.to)
    const content: JSONContent[] = []
    this.#units.forEach((unit, at) => {
      // From the outermost in: Tiptap closes them in reverse, whichever it opened first.
      const order = runs.filter(({ from, to }) => from <= at && at < to).map(({ type }) => type)
      const marks = unit.marks.filter(mark => !without.includes(mark.type)).sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type))
      const last = content.at(-1)
      if (unit.type === 'text' && last?.type === 'text' && JSON.stringify(last.marks) === JSON.stringify(marks)) last.text += unit.text!
      else content.push({ ...unit, marks })
    })
    return content
  }

  /** Take marks off the places where Markdown cannot write them. */
  settle(): void {
    // Code takes a mark as a whole or not at all, because nothing inside it is a sign.
    for (const code of this.#runs('code')) {
      for (const run of ['link', ...SIGNED].flatMap(type => this.#runs(type))) {
        if (run.from < code.to && code.from < run.to && (run.from > code.from || run.to < code.to)) this.#clear(run.type, code.from, code.to)
      }
    }
    // Each round only takes marks away, so this ends.
    while (this.#uncross() || this.#trim());
  }

  /** Of two marks that cross, a link stays whole, and otherwise the one that started first does. */
  #uncross(): boolean {
    const runs = ORDER.flatMap(type => this.#runs(type))
    for (const a of runs) {
      for (const b of runs) {
        if (a.from < b.from && b.from < a.to && a.to < b.to) {
          this.#clear(b.type === 'link' ? a.type : b.type, b.from, a.to)
          return true
        }
        // Tiptap looks one piece of text ahead to see which of two marks ends first, and otherwise opens them in
        // ORDER. Where that is the wrong way round, the first piece goes without one of them.
        if (a.from === b.from && a.to < b.to && ORDER.indexOf(a.type) < ORDER.indexOf(b.type) && this.#pieceEnd(a.from) < a.to) {
          if (a.type === 'link') this.#clear(b.type, a.from, a.to)
          else this.#clear(a.type, a.from, this.#pieceEnd(a.from))
          return true
        }
      }
    }
    return false
  }

  /** Move the ends of marks inwards, past what keeps their signs from working. */
  #trim(): boolean {
    let changed = false
    for (const type of SIGNED) {
      for (const step of [1, -1]) {
        for (let at = step === 1 ? 0 : this.#units.length - 1; at >= 0 && at < this.#units.length; at += step) {
          if (this.#mark(at, type) !== undefined && this.#mark(at - step, type) === undefined && this.#trimAt(type, at, at - step)) changed = true
        }
      }
    }
    return changed
  }

  /** @param at where the mark starts or ends. @param beyond the unit next to it, outside the mark. */
  #trimAt(type: string, at: number, beyond: number): boolean {
    const own = this.#runAt(at, type)
    // Other marks that start or end here too, with their signs either inside those of this mark or outside.
    const others = ORDER.filter(other => other !== type && !(isStar(other) && isStar(type)) && this.#mark(at, other) !== this.#mark(beyond, other))
    const inside = others.filter(other => this.#mark(at, other) !== undefined).map(other => this.#runAt(at, other))
      .filter(({ type: other, from, to }) => from >= own.from && to <= own.to && (to - from < own.to - own.from || ORDER.indexOf(other) > ORDER.indexOf(type)))
    if (inside.length === 0 && this.#isSpace(at)) {
      this.#clear(type, at, at + 1)
      return true
    }
    const outside = others.filter(other => !inside.some(run => run.type === other))
    // Beside `*`, the parser does not take the `~` of a strikethrough for a sign.
    if (outside.length === 0 ? this.#isSign(beyond) : !(isStar(type) && outside.includes('strike'))) return false
    if (inside.length > 0) for (const { from, to } of inside) this.#clear(type, from, to)
    else if (this.#isSign(at)) this.#clear(type, at, at + 1)
    else return false
    return true
  }

  #clear(type: string, from: number, to: number): void {
    for (let at = from; at < to; at += 1) this.#units[at] = { ...this.#units[at]!, marks: this.#units[at]!.marks.filter(mark => mark.type !== type) }
  }

  /** A mark as a value: links to two addresses are two marks. */
  #mark(at: number, type: string): string | undefined {
    const mark = this.#units[at]?.marks.find(item => item.type === type)
    return mark && JSON.stringify(mark)
  }

  #runAt(at: number, type: string): Run {
    const mark = this.#mark(at, type)
    let from = at
    let to = at + 1
    while (from > 0 && this.#mark(from - 1, type) === mark) from -= 1
    while (to < this.#units.length && this.#mark(to, type) === mark) to += 1
    return { type, from, to }
  }

  #runs(type: string): Run[] {
    const runs: Run[] = []
    for (let at = 0; at < this.#units.length; at += 1) {
      if (this.#mark(at, type) === undefined) continue
      const run = this.#runAt(at, type)
      runs.push(run)
      at = run.to - 1
    }
    return runs
  }

  /** Where the marks change next, or an inline node comes. */
  #pieceEnd(at: number): number {
    let end = at + 1
    while (this.#units[at]!.type === 'text' && this.#units[end]?.type === 'text' && ORDER.every(type => this.#mark(at, type) === this.#mark(end, type))) end += 1
    return end
  }

  #isSpace(at: number): boolean { return /\s/.test(this.#units[at]?.text ?? '') }

  /** Anything that is not text is written with signs or a line break. */
  #isSign(at: number): boolean { return /[\p{P}\p{S}\s]/u.test(this.#units[at]?.text ?? ' ') }
}
