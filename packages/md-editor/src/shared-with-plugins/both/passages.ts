/**
 * Remembers a passage of a text by its words and those around it, and finds it again after the text has changed. A
 * passage that is said more than once is only found when something tells which one it was: a comment that says it has
 * lost its place can be put back, one that has silently moved to another place misleads.
 *
 * This only knows plain text, so it works on whatever has some. Spaces and line breaks do not count, as those change
 * when text is wrapped anew, or when a paragraph becomes a list.
 */

export interface Range {
  readonly from: number
  readonly to: number
}

/** A passage as it is kept beside the document. */
export interface Anchor {
  /** Its text. */
  readonly exact: string
  /** The text before and behind it: more of it when the passage is said more than once. */
  readonly prefix: string
  readonly suffix: string
  /** The heading it is under. */
  readonly heading?: string
  /** Where in the text it starts, from 0 to 1. */
  readonly at: number
  /** How many letters of its line are before it, and how many behind. Set when no other line says the same. */
  readonly line?: readonly [number, number]
  /** Set when the text says the same elsewhere: how much what is around the likest other place looks like this, up to 1. */
  readonly alike?: number
  /** What the passage said at first, when that is no longer `exact`. */
  readonly original?: string
}

export const isOverlapping = (a: Range, b: Range): boolean => a.from < b.to && b.from < a.to

/** `unsure`: the text says it in several places, and nothing tells which one was meant. */
export type Found = Range & { readonly state: 'found' | 'changed' } | { readonly state: 'unsure' | 'lost' }

/** How many letters around a passage are kept, and how many when it takes more to tell it from another one. */
const NEAR = 32
export const FAR = 512
/** Two places that look at least this much alike are told apart by more of what is around them. */
const ALIKE = 0.85
/** What a heading counts for among the letters around a passage. */
const HEADING = 8
/** How many letters right beside a passage have to be the same when the text says it elsewhere as well, and how many when it has been rewritten. */
const BESIDE = 8
const FEW = 4
/** A passage with fewer letters than this says little by itself. */
const SHORT = 12
/** How much more one place has to look like the right one than another. */
const CLEAR = 0.08
/** Of a longer passage that has changed, the start and the end are looked for. */
const LONG = 300
/** In how many places a passage is looked at closely. */
const MOST = 1000
const PLACES = 6

const LETTERS = /[^\s\u200B\uFFFC]+/g
/** Two letters with no end of a word between them, or the two halves of one sign. */
const ONE_WORD = /^(?:[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{N}_]{2}|[\u{10000}-\u{10FFFF}])$/u
/** Stands for the start and the end of the text. */
const EDGE = '\u0002'

const lettersOf = (text: string): string => (text.match(LETTERS) ?? []).join('')

/** Whether two texts say the same, however they are wrapped. */
export const isSameText = (a: string, b: string): boolean => a === b || lettersOf(a) === lettersOf(b)

/** A place where a passage may be, in letters. */
interface Place extends Range {
  /** How much what is around it looks like what was around the passage, up to 1. */
  readonly around: number
  /** How many letters right before and right behind it are the same. */
  readonly beside: readonly [number, number]
}

/** The same, and how much the text in it looks like the passage. */
interface Rewritten extends Place {
  readonly like: number
}

export class Passages {
  readonly #text: string
  readonly #headings: readonly { readonly at: number; readonly text: string }[]
  /** The text without what does not count, and where each letter of it is. */
  readonly #letters: string
  readonly #at: Uint32Array

  /** @param headings where the headings are in the text, in order. */
  constructor(text: string, headings: readonly Range[] = []) {
    this.#text = text
    this.#headings = headings.map(({ from, to }) => ({ at: from, text: text.slice(from, to) }))
    const [at, runs] = [new Uint32Array(text.length), [] as string[]]
    let count = 0
    for (const { 0: run, index } of text.matchAll(LETTERS)) {
      runs.push(run)
      for (let step = 0; step < run.length; step += 1) at[count++] = index + step
    }
    this.#letters = runs.join('')
    this.#at = at.subarray(0, count)
  }

  /** @returns undefined when there is no text in the range. */
  describe(range: Range): Anchor | undefined {
    const [from, to] = [this.#indexOf(range.from), this.#indexOf(range.to)]
    if (from >= to) return undefined
    const heading = this.#headingAt(from)
    const others = this.#placesOf(this.#letters.slice(from, to)).filter(at => at !== from)
    const [left, right] = this.#lineAround(from, to)
    const isOnly = !others.some(at => this.#letters.startsWith(this.#letters.slice(from - left, to + right), at - left))
    let anchor: Anchor | undefined
    for (let far = NEAR; far <= FAR && (anchor?.alike ?? 1) >= ALIKE; far *= 2) {
      const wider: Anchor = {
        exact: this.#cut(from, to),
        prefix: this.#cut(Math.max(0, from - far), from),
        suffix: this.#cut(to, Math.min(this.#letters.length, to + far)),
        ...heading === undefined ? {} : { heading },
        at: from / this.#letters.length,
        ...isOnly && { line: [left, right] },
      }
      if (others.length === 0) return wider
      const around = new Around(wider)
      const alike = Math.max(...this.#nearest(others, from, around).map(at => this.#placeAt(at, at + to - from, around).around))
      if (anchor === undefined || alike < anchor.alike!) anchor = { ...wider, alike }
    }
    return anchor
  }

  find(anchor: Anchor): Found {
    const exact = lettersOf(anchor.exact)
    if (exact === '') return { state: 'lost' }
    const starts = this.#placesOf(exact)
    if (starts.length === 1 && anchor.alike === undefined) return this.#found(anchor, starts[0]!, starts[0]! + exact.length)
    const around = new Around(anchor)
    const places = this.#nearest(starts, Math.round(anchor.at * this.#letters.length), around)
      .map(from => this.#placeAt(from, from + exact.length, around))
      .sort((a, b) => b.around - a.around)
    const [best, next] = places
    // The same line is where it was, whatever is around that. A word in a line of its own has nothing to go by.
    const { line = [0, 0] } = anchor
    const [same, ...more] = Math.max(...line) === 0 ? [] : places.filter(({ beside }) => beside.every((letters, side) => letters >= line[side]!))
    if (same !== undefined && more.length === 0) return this.#found(anchor, same.from, same.to)
    if (best !== undefined && this.#isIt(anchor, best, next) && !places.some(place => isBetween(best, place))) return this.#found(anchor, best.from, best.to)
    if (best !== undefined && isUnchanged(best)) {
      // Everything near it is the same as well. In the same text it is still in the same place.
      const same = starts.find(from => from / this.#letters.length === anchor.at)
      if (same !== undefined && isUnchanged(this.#placeAt(same, same + exact.length, around))) return this.#found(anchor, same, same + exact.length)
    }
    const rewritten = this.#rewritten(anchor, exact, around)
    // Places with the same text have been looked at already, and may be what was beside it.
    if (rewritten !== undefined && !places.some(place => isOverlapping(place, rewritten) || isBetween(rewritten, place))) return this.#found(anchor, rewritten.from, rewritten.to)
    return { state: starts.length > 0 ? 'unsure' : 'lost' }
  }

  /**
   * What someone has put in the place of a passage that `find` does not find, whatever that says now: all that is around
   * it, and nowhere else, is as it was. Text of several lines in the place of a part of one is not taken for it.
   */
  replaced(anchor: Anchor): Found {
    const around = new Around(anchor)
    const isInLine = !anchor.exact.includes('\n')
    const [place, ...others] = this.#placesBetween(around.before, around.behind, FAR)
      .filter(({ from, to }) => isUnchanged(this.#placeAt(from, to, around)))
      .map(({ from, to }) => this.#found(anchor, ...this.#wholeWords(from, to)))
    const isKnown = anchor.alike !== 1 && lettersOf(anchor.prefix + anchor.suffix).length >= BESIDE
    if (!isKnown || place === undefined || !('from' in place) || others.length > 0) return { state: 'lost' }
    return isInLine && this.#text.slice(place.from, place.to).includes('\n') ? { state: 'lost' } : place
  }

  /** Whether a place with the same text is where the passage was, `next` being the next best one. */
  #isIt({ alike }: Anchor, best: Place, next: Place | undefined): boolean {
    if (next?.around === best.around) return false
    // What is around it has not changed, and was not like this anywhere else.
    if (isUnchanged(best)) return alike !== 1
    return best.around > (alike ?? 0) + CLEAR && best.around > (next?.around ?? 0) + CLEAR && isBeside(best, BESIDE)
  }

  /** The passage after someone has changed its words. */
  #rewritten(anchor: Anchor, exact: string, around: Around): Rewritten | undefined {
    const scoreOf = ({ like, around }: Rewritten): number => like + around
    const aligned = exact.length > LONG ? this.#longPlaces(exact, around) : this.#alignedPlaces(around.before, exact, around.behind)
    const between = this.#placesBetween(around.before, around.behind, exact.length * 4, PLACES)
      .map(({ from, to }) => ({ from, to, like: likeness(exact, this.#letters.slice(from, to)) }))
    const places = [...aligned, ...between]
      .map(({ from, to, like }): Rewritten => ({ ...this.#placeAt(...this.#wholeWords(from, to), around), like }))
      .sort((a, b) => scoreOf(b) - scoreOf(a))
    const best = places.find(isRewritten)
    if (best === undefined || anchor.alike !== undefined && best.around <= anchor.alike + CLEAR) return undefined
    // The same place may be found several times.
    return places.some(place => !isOverlapping(place, best) && scoreOf(place) > scoreOf(best) - CLEAR * 2) ? undefined : best
  }

  /** The places right between the text that was before a passage and the text that was behind it, with less than `most` letters in them. */
  #placesBetween(before: string, behind: string, most: number, count = Infinity): Range[] {
    const [head, tail] = [before.replace(EDGE, '').slice(-NEAR), behind.replace(EDGE, '').slice(0, NEAR)]
    return (head === '' ? [0] : this.#placesOf(head).slice(0, count)).flatMap((at) => {
      const from = at + head.length
      const to = tail === '' ? this.#letters.length : this.#letters.indexOf(tail, from)
      return to > from && to - from < most ? [{ from, to }] : []
    })
  }

  #longPlaces(exact: string, { before, behind }: Around): (Range & { like: number })[] {
    const half = LONG / 2
    const ends = this.#alignedPlaces(exact.slice(-half - NEAR, -half), exact.slice(-half), behind)
    return this.#alignedPlaces(before, exact.slice(0, half), exact.slice(half, half + NEAR)).flatMap(start => ends
      .filter(({ from, to }) => from >= start.to && to - start.from < exact.length * 2 && to - start.from > exact.length / 2)
      .map(end => ({ from: start.from, to: end.to, like: Math.min(start.like, end.like) })))
  }

  /** The places that look most like `exact` between `before` and `behind`. */
  #alignedPlaces(before: string, exact: string, behind: string): (Range & { like: number })[] {
    const [head, tail] = [before.replace(EDGE, '').slice(-NEAR), behind.replace(EDGE, '').slice(0, NEAR)]
    const pattern = head + exact + tail
    return densest(this.#letters, pattern).flatMap((middle) => {
      const start = Math.max(0, middle - pattern.length)
      const found = align(this.#letters.slice(start, middle + pattern.length), pattern, head.length, head.length + exact.length)
      return found.from < found.to ? [{ ...found, from: start + found.from, to: start + found.to }] : []
    })
  }

  #found({ exact, original }: Anchor, from: number, to: number): Found {
    const range = { from: this.#at[from]!, to: this.#at[to - 1]! + 1 }
    return { state: isSameText(original ?? exact, this.#text.slice(range.from, range.to)) ? 'found' : 'changed', ...range }
  }

  #placeAt(from: number, to: number, around: Around): Place {
    return { from, to, around: around.compare(this.#letters, from, to, this.#headingAt(from)), beside: around.beside(this.#letters, from, to) }
  }

  /** How many letters of its line are before a passage, and how many behind it, as far as they are kept. */
  #lineAround(from: number, to: number): [number, number] {
    let [left, right] = [0, 0]
    while (left < NEAR && !this.#startsLine(from - left)) left += 1
    while (right < NEAR && !this.#startsLine(to + right)) right += 1
    return [left, right]
  }

  /** Whether a line starts with a letter, or ends before it. */
  #startsLine(at: number): boolean {
    return at === 0 || at === this.#letters.length || this.#text.slice(this.#at[at - 1]! + 1, this.#at[at]).includes('\n')
  }

  /** All places where a text starts. */
  #placesOf(exact: string): number[] {
    const places: number[] = []
    for (let at = this.#letters.indexOf(exact); at !== -1; at = this.#letters.indexOf(exact, at + 1)) places.push(at)
    return places
  }

  /** Of a word that is everywhere, the places that have most in common right beside it. */
  #nearest(starts: number[], from: number, around: Around): number[] {
    if (starts.length <= MOST) return starts
    const shared = new Map(starts.map((at) => {
      const [left, right] = around.beside(this.#letters, at, at + around.size)
      return [at, left + right]
    }))
    return starts.sort((a, b) => shared.get(b)! - shared.get(a)! || Math.abs(a - from) - Math.abs(b - from)).slice(0, MOST)
  }

  /** Nobody marks half a word, or half an emoji. Chinese has no spaces to tell its words by. */
  #wholeWords(from: number, to: number): [number, number] {
    const isInside = (at: number): boolean => at > 0 && this.#at[at] === this.#at[at - 1]! + 1 && ONE_WORD.test(this.#letters.slice(at - 1, at + 1))
    while (isInside(from)) from -= 1
    while (isInside(to)) to += 1
    return [from, to]
  }

  #headingAt(from: number): string | undefined {
    const at = this.#at[from] ?? this.#text.length
    let [low, high] = [0, this.#headings.length]
    while (low < high) {
      const middle = low + high >> 1
      if (this.#headings[middle]!.at <= at) low = middle + 1
      else high = middle
    }
    return this.#headings[low - 1]?.text
  }

  /** The number of letters before a position of the text. */
  #indexOf(position: number): number {
    let [low, high] = [0, this.#at.length]
    while (low < high) {
      const middle = low + high >> 1
      if (this.#at[middle]! < position) low = middle + 1
      else high = middle
    }
    return low
  }

  /** The text from one letter to another, as people read it. */
  #cut(from: number, to: number): string {
    return from >= to ? '' : this.#text.slice(this.#at[from], this.#at[to - 1]! + 1).replace(/[\uFFFC\u200B]/g, '')
  }
}

/** What was around a passage, to be compared with what is around a place. */
class Around {
  readonly before: string
  readonly behind: string
  readonly size: number
  readonly #heading: string | undefined
  readonly #far: number
  readonly #first: string
  readonly #last: string
  readonly #pairs: readonly [Map<number, number>, Map<number, number>]

  constructor({ exact, prefix, suffix, heading }: Anchor) {
    const letters = lettersOf(exact)
    const [before, behind] = [lettersOf(prefix), lettersOf(suffix)]
    // Less than that is all there was.
    this.before = before.length < NEAR ? EDGE + before : before
    this.behind = behind.length < NEAR ? behind + EDGE : behind
    this.size = letters.length
    this.#far = Math.max(NEAR, before.length, behind.length)
    this.#heading = heading === undefined ? undefined : lettersOf(heading)
    this.#first = letters.slice(0, 1)
    this.#last = letters.slice(-1)
    this.#pairs = [pairsOf(this.before + this.#first), pairsOf(this.#last + this.behind)]
  }

  /** How many letters are the same right before and right behind a place, or as good as enough when there are no more. */
  beside(text: string, from: number, to: number): [number, number] {
    const { before, behind } = this
    let [left, right] = [0, 0]
    while (left < before.length && before[before.length - 1 - left] === (text[from - 1 - left] ?? EDGE)) left += 1
    while (right < behind.length && behind[right] === (text[to + right] ?? EDGE)) right += 1
    return [left === before.length ? this.#far : left, right === behind.length ? this.#far : right]
  }

  /** @returns 1 when nothing has changed. */
  compare(text: string, from: number, to: number, heading: string | undefined): number {
    const [far, end] = [this.#far, text.length]
    const before = (from < far ? EDGE : '') + text.slice(Math.max(0, from - far), from) + this.#first
    const behind = this.#last + text.slice(to, to + far) + (to + far > end ? EDGE : '')
    const [left, right] = [this.before.length, this.behind.length]
    const same = HEADING * (this.#heading === undefined || heading === undefined ? Number(this.#heading === heading) : likeness(this.#heading, lettersOf(heading)))
    return (inCommon(this.#pairs[0], before) + inCommon(this.#pairs[1], behind) + same) / (left + right + HEADING)
  }
}

/** Every two letters that stand side by side, and how often. */
function pairsOf(text: string): Map<number, number> {
  const pairs = new Map<number, number>()
  for (let at = 1; at < text.length; at += 1) {
    const pair = text.charCodeAt(at - 1) << 16 | text.charCodeAt(at)
    pairs.set(pair, (pairs.get(pair) ?? 0) + 1)
  }
  return pairs
}

function inCommon(pairs: ReadonlyMap<number, number>, text: string): number {
  let shared = 0
  for (const [pair, count] of pairsOf(text)) shared += Math.min(count, pairs.get(pair) ?? 0)
  return shared
}

const likeness = (a: string, b: string): number => a === b ? 1 : 2 * inCommon(pairsOf(a), b) / Math.max(1, a.length + b.length - 2)

/**
 * Whether a place says what the passage said, in other words. With less in common than this it was the wrong place more
 * often than the right one, in notes that were rewritten at random.
 */
function isRewritten(place: Rewritten): boolean {
  const { like, around } = place
  return isBeside(place, FEW) && like >= 0.45 && like + around >= 1.15
}

/** Whether what is around a place is what was around the passage. Two lines that have changed places have the same letters in them. */
const isUnchanged = ({ around, beside }: Place): boolean => around === 1 && Math.min(...beside) >= NEAR

/** Whether a place may have come between the passage, which would then be the other one, and what was beside it. */
const isBetween = (place: Place, other: Place): boolean => other.beside.some((same, side) => same >= FEW && same > place.beside[side]!)

/** Whether at least so many letters right beside a place are the same. A short passage needs some on both sides. */
const isBeside = ({ from, to, beside }: Place, least: number): boolean => Math.max(...beside) >= least && (to - from >= SHORT || Math.min(...beside) >= FEW)

/** The middles of the parts of a text that have the most pairs of letters in common with a pattern. */
function densest(text: string, pattern: string): number[] {
  const [wanted, seen] = [new Uint16Array(65536), new Uint16Array(65536)]
  const hash = (from: string, at: number): number => from.charCodeAt(at) * 31 + from.charCodeAt(at + 1) & 0xFFFF
  for (let at = 0; at < pattern.length - 1; at += 1) wanted[hash(pattern, at)]! += 1
  const counts = new Uint16Array(Math.max(0, text.length - 1))
  let shared = 0
  for (let at = 0; at < counts.length; at += 1) {
    const coming = hash(text, at)
    if (wanted[coming]! > 0 && ++seen[coming]! <= wanted[coming]!) shared += 1
    if (at >= pattern.length) {
      const leaving = hash(text, at - pattern.length)
      if (wanted[leaving]! > 0 && seen[leaving]!-- <= wanted[leaving]!) shared -= 1
    }
    counts[at] = shared
  }
  const middles: number[] = []
  // Less in common than a fifth is a matter of chance.
  for (let least = pattern.length / 5; middles.length < PLACES;) {
    let best = -1
    for (let at = 0; at < counts.length; at += 1) if (counts[at]! > least && (best === -1 || counts[at]! > counts[best]!)) best = at
    if (best === -1) break
    middles.push(best - (pattern.length >> 1))
    counts.fill(0, Math.max(0, best - (pattern.length >> 1)), best + (pattern.length >> 1) + 1)
  }
  return middles
}

/** Lay a pattern along the part of a text it fits best, and see where its letters from `start` to `end` come to lie. */
function align(text: string, pattern: string, start: number, end: number): Range & { readonly like: number } {
  const width = text.length + 1
  /** For each letter of the pattern and place in the text, how it got there. */
  const steps = new Uint8Array((pattern.length + 1) * width)
  const [BOTH, SKIP, EXTRA] = [0, 1, 2]
  let costs = new Uint32Array(width)
  for (let row = 1; row <= pattern.length; row += 1) {
    const next = new Uint32Array(width)
    next[0] = row
    steps[row * width] = SKIP
    for (let column = 1; column < width; column += 1) {
      const both = costs[column - 1]! + (pattern[row - 1] === text[column - 1] ? 0 : 1)
      const skip = costs[column]! + 1
      const extra = next[column - 1]! + 1
      next[column] = Math.min(both, skip, extra)
      steps[row * width + column] = next[column] === both ? BOTH : next[column] === skip ? SKIP : EXTRA
    }
    costs = next
  }
  let column = costs.indexOf(Math.min(...costs))
  /** Where each letter of the pattern is in the text, if it is there, and where it would be. */
  const [same, near] = [new Int32Array(pattern.length + 1).fill(-1), new Int32Array(pattern.length + 1)]
  near[pattern.length] = column
  for (let row = pattern.length; row > 0;) {
    const step = steps[row * width + column]
    if (step !== EXTRA) row -= 1
    if (step !== SKIP) column -= 1
    if (step === EXTRA) continue
    near[row] = column
    if (step === BOTH && pattern[row] === text[column]) same[row] = column
  }
  // What is new right beside the passage belongs to it only when a word at its end has made way.
  const from = same[start]! >= 0 ? same[start]! : start > 0 && same[start - 1]! >= 0 ? same[start - 1]! + 1 : near[start]!
  const to = same[end - 1]! >= 0 ? same[end - 1]! + 1 : end < pattern.length && same[end]! >= 0 ? same[end]! : near[end]!
  const kept = same.subarray(start, end).filter(at => at >= 0).length
  return { from, to, like: 2 * kept / Math.max(1, end - start + to - from) }
}
