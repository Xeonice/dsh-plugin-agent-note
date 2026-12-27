/**
 * Takes what the user changes in a note over into another text of it: the one it would have without the changes of
 * agents. Together they say at any time what agents changed, whatever the user has written since.
 */

/** A part of one text that another one has something else for. Either part may be empty. */
interface Hunk {
  readonly from: number
  readonly to: number
  /** Where the other part is, in the other text. */
  readonly start: number
  readonly end: number
}

/** How many tokens two texts may differ in, as comparing takes the square of it. Beyond that, only lines are compared, by those that are there once. */
const MOST = 1000

/** A sign of a script without spaces is a word by itself. */
const WORDS = /\p{Script=Han}|(?:(?!\p{Script=Han})[\p{L}\p{M}\p{N}_])+|[^\S\n]+|[^]/gu

/**
 * Do to `theirs` what turned `base` into `mine`. A correction inside a passage that `theirs` has otherwise is part of
 * that passage, and left out; whole lines added there are not, and come behind it. A change that goes beyond the passage
 * settles it: there the result says what `mine` says.
 * @param isKept - nothing is settled: what `theirs` has otherwise stays, along with all that `mine` has done to that place.
 */
export function merge(base: string, mine: string, theirs: string, isKept = false): string {
  if (theirs === base) return mine
  const [changes, others] = [hunksOf(base, mine), hunksOf(base, theirs)]
  const text = new Text()
  /** What of `base` is done, and how much longer `mine` is up to there. */
  let done = 0
  let growth = 0
  while (changes.length > 0 || others.length > 0) {
    const first = isFirst(changes[0], others[0]) ? changes[0]! : others[0]!
    const { from } = first
    let { to } = first
    if (first === changes[0] && isInto(others[0], base, theirs, first) && !mine.slice(first.start, first.end).endsWith('\n')) to = others[0]!.to
    const [ours, own]: [Hunk[], Hunk[]] = [[], []]
    for (let found = true; found;) {
      found = false
      for (const [rest, taken] of [[changes, ours], [others, own]] as const) {
        while (rest[0] === first || rest[0] !== undefined && meets(rest[0], from, to)) {
          to = Math.max(to, rest[0].to)
          taken.push(rest.shift()!)
          found = true
        }
      }
    }
    text.add(base.slice(done, from))
    const start = from + growth
    growth += ours.reduce((sum, hunk) => sum + (hunk.end - hunk.start) - (hunk.to - hunk.from), 0)
    done = to
    if (isKept && ours.length > 0 && own.length > 0) {
      const [head, tail] = [own[0]!, own.at(-1)!]
      text.add(theirs.slice(head.start - (head.from - from), tail.end + (to - tail.to)))
      continue
    }
    const said = mine.slice(start, to + growth)
    const kept = own.length === 1 && own[0]!.from === from && own[0]!.to === to ? theirs.slice(own[0]!.start, own[0]!.end) : undefined
    if (from === to && !text.isBetween && isBetweenLines(base, from) && said.endsWith('\n')) {
      // An agent has made one line of those around it.
      text.owe(addedLines(mine, start, to + growth))
      text.add(kept ?? '')
    } else if (kept === undefined) text.add(said)
    // Where an agent took something out, the user may put it back, or write something else, maybe above a line that has lost its start.
    else if (from === to && ours.length > 0) {
      const isAbove = isBetweenLines(base, from) && said.endsWith('\n') && !kept.endsWith('\n')
      text.add(isAbove ? said + kept : said.includes(kept) ? said : kept.includes(said) ? kept : kept + said)
    }
    else if (ours.length === 0 || ours[0]!.from > from || ours.at(-1)!.to < to) {
      text.add(kept)
      const theirOwn = new Set(linesOf(base.slice(from, to)).map(line => line.trim()))
      for (const { start, end } of ours) text.owe(addedLines(mine, start, end).filter(line => isEmpty(line) || !theirOwn.has(line.trim())))
    } else text.add(said)
  }
  text.add(base.slice(done))
  return text.toString()
}

const isBetweenLines = (text: string, at: number): boolean => at === 0 || text[at - 1] === '\n'

/** The lines of a text that are in a part of it from start to end, and an empty one where one is next to them. */
function addedLines(text: string, start: number, end: number): string[] {
  const from = isBetweenLines(text, start) ? start : text.indexOf('\n', start) + 1
  const to = end === text.length || text[end - 1] === '\n' ? end : text[end] === '\n' ? end + 1 : text.lastIndexOf('\n', end) + 1
  if (from < start || from >= to) return []
  const lines = linesOf(`${text.slice(from, to)}${text[to - 1] === '\n' ? '' : '\n'}`)
  const above = text.slice(text.lastIndexOf('\n', from - 2) + 1, from)
  const [below = ''] = linesOf(text.slice(to, to + 100))
  return [...above.endsWith('\n') && isEmpty(above) ? ['\n'] : [], ...lines, ...below.endsWith('\n') && isEmpty(below) ? ['\n'] : []]
}

const isEmpty = (line: string): boolean => line.trim() === ''

/** A text as it is put together, with lines that go where the next line starts. */
class Text {
  #text = ''
  #owed: string[] = []

  add(part: string): void {
    if (this.#owed.length > 0 && part !== '') {
      const end = this.isBetween ? 0 : part.indexOf('\n') + 1
      this.#text += part.slice(0, end)
      part = part.slice(end)
      if (this.isBetween && part !== '') this.#settle(part)
    }
    this.#text += part
  }

  /** @param lines - may start and end with empty ones, which say what the others are apart from. */
  owe(lines: readonly string[]): void {
    if (!lines.every(isEmpty)) this.#owed.push(...lines)
  }

  toString(): string {
    if (this.#owed.length > 0) {
      if (!this.isBetween) this.#text += '\n'
      this.#settle('')
    }
    return this.#text
  }

  /** Whether it ends where a line does. */
  get isBetween(): boolean {
    return isBetweenLines(this.#text, this.#text.length)
  }

  /** Put the lines in what `next` comes behind. */
  #settle(next: string): void {
    const [first, last] = [this.#owed.findIndex(line => !isEmpty(line)), this.#owed.findLastIndex(line => !isEmpty(line))]
    const above = this.#text.slice(this.#text.lastIndexOf('\n', this.#text.length - 2) + 1)
    const below = next.slice(0, next.indexOf('\n') + 1 || undefined)
    if (!isEmpty(above) && (first > 0 || !areItems(above, this.#owed[first]!))) this.#text += '\n'
    this.#text += this.#owed.slice(first, last + 1).join('')
    if (!isEmpty(below) && (last < this.#owed.length - 1 || !areItems(this.#owed[last]!, below))) this.#text += '\n'
    this.#owed = []
  }
}

/** Whether two lines can follow each other without becoming one paragraph. */
const areItems = (above: string, below: string): boolean => [above, below].every(line => /^\s*(?:[-*+]\s|\d{1,9}[.)]\s|>|\|)/.test(line))

/** Which of two parts comes first. What is added right before a part comes before it. */
function isFirst(change: Hunk | undefined, other: Hunk | undefined): boolean {
  if (change === undefined || other === undefined) return other === undefined
  return change.from < other.from || change.from === other.from && change.to < other.to
}

/** Whether a part has something of a range, or nothing just like it does, in the same place. */
function meets(hunk: Hunk, from: number, to: number): boolean {
  return hunk.from < to && hunk.to > from || from === to && hunk.from === from && hunk.to === to
}

/** What makes a line a heading, an item, a quote, a row or the edge of code, as long as nothing comes before it. */
const SIGN = /^[^\S\n]*(?:#{1,6}\s|[-*+]\s|\d{1,9}[.)]\s|>|\||```|~~~)/

/**
 * Whether something that is added at the start of a line is a part of the change of an agent that begins there: `theirs` does not have
 * the line at all, or has one instead that would not be what it is with that before it.
 */
function isInto(other: Hunk | undefined, base: string, theirs: string, { from, to }: Hunk): boolean {
  if (from !== to || other?.from !== from || other.to === from || !isBetweenLines(base, from)) return false
  return other.start === other.end ? isBetweenLines(base, other.to) : SIGN.test(theirs.slice(other.start, other.end))
}

/** Where two texts differ, by words. Lines are compared first, as there are less of them. */
function hunksOf(before: string, after: string): Hunk[] {
  return compare(linesOf(before), linesOf(after), true).flatMap(({ from, to, start, end }) =>
    compare(wordsOf(before.slice(from, to)), wordsOf(after.slice(start, end)))
      .map(hunk => ({ from: from + hunk.from, to: from + hunk.to, start: start + hunk.start, end: start + hunk.end })))
}

const linesOf = (text: string): string[] => text.match(/[^\n]*\n|[^\n]+$/g) ?? []
const wordsOf = (text: string): string[] => text.match(WORDS) ?? []

/** What is the same in two lists: where it begins in each, and how many tokens it has. */
interface Run {
  readonly row: number
  readonly column: number
  readonly count: number
}

/** A part of each of two lists. */
interface Part {
  readonly top: number
  readonly bottom: number
  readonly left: number
  readonly right: number
}

/** Where two lists of tokens differ. Places are given in the texts the tokens make up. */
function compare(before: readonly string[], after: readonly string[], areLines = false): Hunk[] {
  const same = sharedIn(before, after, { top: 0, bottom: before.length, left: 0, right: after.length }, areLines)
  const [places, others] = [placesOf(before), placesOf(after)]
  return same.slice(1).flatMap((run, at) => {
    const { row, column, count } = same[at]!
    const hunk = { from: places[row + count]!, to: places[run.row]!, start: others[column + count]!, end: others[run.column]! }
    return hunk.from === hunk.to && hunk.start === hunk.end ? [] : [hunk]
  })
}

/** What two parts share, first to last, always with a run at the start and one at the end of both. */
function sharedIn(before: readonly string[], after: readonly string[], { top, bottom, left, right }: Part, areLines: boolean): Run[] {
  let head = 0
  while (top + head < bottom && left + head < right && before[top + head] === after[left + head]) head += 1
  let tail = 0
  while (bottom - tail > top + head && right - tail > left + head && before[bottom - tail - 1] === after[right - tail - 1]) tail += 1
  const part = { top: top + head, bottom: bottom - tail, left: left + head, right: right - tail }
  return [
    { row: top, column: left, count: head },
    ...shortest(before, after, part) ?? (areLines ? aroundSingles(before, after, part) : []),
    { row: bottom - tail, column: right - tail, count: tail },
  ]
}

/** The same for parts with many differences: what is there only once in both keeps its place, and the rest is compared between that. */
function aroundSingles(before: readonly string[], after: readonly string[], { top, bottom, left, right }: Part): Run[] {
  const [rows, columns] = [singlesOf(before, top, bottom), singlesOf(after, left, right)]
  const pairs = [...rows].flatMap(([token, row]) => columns.has(token) ? [{ row, column: columns.get(token)! }] : [])
  const runs: Run[] = []
  let [row, column] = [top, left]
  for (const single of inOrder(pairs)) {
    runs.push(...sharedIn(before, after, { top: row, bottom: single.row, left: column, right: single.column }, true), { ...single, count: 1 })
    ;[row, column] = [single.row + 1, single.column + 1]
  }
  if (runs.length > 0) runs.push(...sharedIn(before, after, { top: row, bottom, left: column, right }, true))
  return runs
}

/** Where the tokens are that a part has only once, in their order. */
function singlesOf(tokens: readonly string[], from: number, to: number): Map<string, number> {
  const places = new Map<string, number>()
  const more = new Set<string>()
  for (let at = from; at < to; at += 1) {
    if (places.has(tokens[at]!)) more.add(tokens[at]!)
    places.set(tokens[at]!, at)
  }
  for (const token of more) places.delete(token)
  return places
}

/** The most of the pairs that come in the same order in both lists. They are given in the order of the first one. */
function inOrder<T extends { readonly column: number }>(pairs: readonly T[]): T[] {
  /** For each length, the pair with the lowest column that a row of that many can end with. */
  const ends: number[] = []
  const previous = new Int32Array(pairs.length)
  pairs.forEach(({ column }, index) => {
    let [low, high] = [0, ends.length]
    while (low < high) {
      const middle = low + high >> 1
      if (pairs[ends[middle]!]!.column < column) low = middle + 1
      else high = middle
    }
    previous[index] = low === 0 ? -1 : ends[low - 1]!
    ends[low] = index
  })
  const row: T[] = []
  for (let index = ends.at(-1) ?? -1; index !== -1; index = previous[index]!) row.push(pairs[index]!)
  return row.reverse()
}

/** The shortest way from one part to the other, after E. W. Myers; undefined when it takes too many steps. */
function shortest(before: readonly string[], after: readonly string[], { top, bottom, left, right }: Part): Run[] | undefined {
  const [height, width] = [bottom - top, right - left]
  if (height === 0 || width === 0) return []
  const most = Math.min(MOST, height + width)
  /** For each diagonal how far down it leads with the edits so far, and the same for every number of edits before. */
  const reach = new Int32Array(2 * most + 3)
  const history: Int32Array[] = []
  const isDown = (edits: number, diagonal: number, from: Int32Array, middle: number): boolean =>
    diagonal === -edits || diagonal !== edits && from[middle + diagonal - 1]! < from[middle + diagonal + 1]!
  for (let edits = 0; edits <= most; edits += 1) {
    history.push(reach.slice(most + 1 - edits - 1, most + 1 + edits + 2))
    for (let diagonal = -edits; diagonal <= edits; diagonal += 2) {
      // Down takes a token of `after` in, to the right leaves one of `before` out. `row` counts those of `before`.
      let row = isDown(edits, diagonal, reach, most + 1) ? reach[most + 1 + diagonal + 1]! : reach[most + 1 + diagonal - 1]! + 1
      while (row < height && row - diagonal < width && before[top + row] === after[left + row - diagonal]) row += 1
      reach[most + 1 + diagonal] = row
      if (row < height || row - diagonal < width) continue
      return trace(edits, diagonal, row)
    }
  }
  return undefined

  function trace(edits: number, diagonal: number, row: number): Run[] {
    const runs: Run[] = []
    for (; edits >= 0; edits -= 1) {
      const from = history[edits]!
      const down = isDown(edits, diagonal, from, edits + 1)
      const start = edits === 0 ? 0 : down ? from[edits + 1 + diagonal + 1]! : from[edits + 1 + diagonal - 1]! + 1
      if (row > start) runs.push({ row: top + start, column: left + start - diagonal, count: row - start })
      row = edits === 0 ? 0 : down ? start : start - 1
      diagonal += down ? 1 : -1
    }
    return runs.reverse()
  }
}

/** Where each token starts, and where the last one ends. */
function placesOf(tokens: readonly string[]): Uint32Array {
  const places = new Uint32Array(tokens.length + 1)
  tokens.forEach((token, at) => { places[at + 1] = places[at]! + token.length })
  return places
}
