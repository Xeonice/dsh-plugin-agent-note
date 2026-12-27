/** What the user has gathered to go with the next message from the box over the window. It is still there after a reload, and after the user has quit dsh, as what they have written about it is. */
import { MAX_PASSAGE, short } from '../../../../md-comments/src/shared-with-plugins/client/message.ts'
import { Store } from '../../../../md-comments/src/shared-with-plugins/client/store.ts'
import { isText, listFrom, partsOf, recall, remember, type Parts } from '../../../../md-comments/src/shared-with-plugins/client/stored.ts'
import { KEYS } from '../browser-keys.ts'
import type { InFront, Origin, Piece, Where } from '../looking-at/piece.ts'

/** Something as a whole, or a piece that the user has selected. */
export type Thing = InFront | { readonly kind: 'piece'; readonly piece: Piece }

/** Tells it from the others. The same thing has the same one each time, so nothing is there twice. */
export const idOf = (thing: Thing): string =>
  thing.kind === 'file' ? `file:${thing.path}` : thing.kind === 'site' ? `site:${thing.url}` : `piece:${JSON.stringify(thing.piece)}`

/** What it is, or what it is a piece of. */
export const sourceOf = (thing: Thing): InFront | Origin => thing.kind === 'piece' ? thing.piece.origin : thing

/** What the agent has with it as a whole. */
export function wholeOf(thing: Thing): string {
  const source = sourceOf(thing)
  return idOf(source.kind === 'file' ? source : thing)
}

export interface Gathered {
  readonly things: readonly Thing[]
  /** Id of the one that has come by itself, until the user adds another. */
  readonly own: string | undefined
  /** What does not come by itself any more. */
  readonly had: Had
}

interface Had {
  /** The conversation this goes for. Undefined for one that is still to be started. */
  readonly session: string | undefined
  /** What came by itself in it, or went to it: the agent knows of that, or the user has taken it out. */
  readonly wholes: readonly string[]
}

/** What the box is like at the moment it is opened. */
export interface Opening {
  /** The conversation the next message goes to. Undefined for a new one. */
  readonly session: string | undefined
  /** Whether something else than text is in the box besides what is in here. */
  readonly hasMore: boolean
  readonly hasText: boolean
}

export class GatheredStore extends Store<Gathered> {
  /** The user has taken something out. What they have in front of them does not take its place, until they begin anew. */
  #isSettled = false

  constructor() { super(gatheredFrom(recall(KEYS.gathered, value => value, true))) }

  protected override set(value: Gathered): void {
    remember(KEYS.gathered, new Map(Object.entries(value)), true)
    super.set(value)
  }

  /** @returns the id it has in here. */
  add(thing: Thing): string {
    // More than that no message says, and a selection can be a whole file.
    const taken = thing.kind === 'piece' ? { ...thing, piece: { ...thing.piece, text: short(thing.piece.text.replace(/^\s*\n|\s+$/g, ''), MAX_PASSAGE) } } : thing
    const { things, own } = this.getSnapshot()
    const id = idOf(taken)
    // A piece says itself what it is from. All of that is only there as the user had it in front of them.
    const left = thing.kind === 'piece' && wholeOf(thing) === own ? things.filter(one => idOf(one) !== own) : things
    if (!things.some(one => idOf(one) === id)) this.#put({ things: [...left, taken], own: undefined })
    return id
  }

  /** The user opens the box and has not said what they want to ask about, so it may well be what is in front of them. That comes once in a conversation. */
  open(inFront: InFront | undefined, { session, hasMore, hasText }: Opening): void {
    const { things, had } = this.getSnapshot()
    if (inFront === undefined || hasMore || things.length > 0) return
    const isBeginning = session === undefined && !hasText
    const wholes = isBeginning || had.session !== session ? [] : had.wholes
    const own = idOf(inFront)
    if (!wholes.includes(own)) this.#put({ things: [inFront], own, had: { session, wholes: [...wholes, own] } })
  }

  /** The user has something else in front of them while the box is there. As long as they have not begun anything, it is about that. */
  follow(inFront: InFront, opening: Opening): void {
    const { things, own } = this.getSnapshot()
    const isOwn = things.length === 1 && idOf(things[0]!) === own
    if (this.#isSettled || opening.hasMore || opening.hasText || things.length > 0 && !isOwn || isOwn && idOf(inFront) === own) return
    this.close(opening)
    this.open(inFront, opening)
  }

  /** The user puts the box away. Without a word about what has come by itself, that goes again: something else may be in front of them by the next time. */
  close({ hasMore, hasText }: Omit<Opening, 'session'>): void {
    const { things, own, had } = this.getSnapshot()
    this.#isSettled = false
    if (hasMore || hasText || things.length !== 1 || idOf(things[0]!) !== own) return
    this.#put({ things: [], own: undefined, had: { ...had, wholes: had.wholes.filter(id => id !== own) } })
  }

  drop(id: string): void {
    this.#isSettled = true
    this.#put({ things: this.getSnapshot().things.filter(thing => idOf(thing) !== id) })
  }

  /** A conversation has got these. What was added since then goes with the next message. */
  sent(gone: readonly Thing[], session: string): void {
    const { things, had } = this.getSnapshot()
    const ids = new Set(gone.map(idOf))
    this.#isSettled = false
    this.#put({
      things: things.filter(thing => !ids.has(idOf(thing))),
      had: { session, wholes: [...new Set([...had.session === undefined || had.session === session ? had.wholes : [], ...gone.map(wholeOf)])] },
    })
  }

  #put(change: Partial<Gathered>): void { this.set({ ...this.getSnapshot(), ...change }) }
}

const isNumber = (value: unknown): value is number => typeof value === 'number'

/** What the browser has kept can be from another version. */
function gatheredFrom(kept: readonly (readonly [string, unknown])[]): Gathered {
  const { things, own, had } = Object.fromEntries(kept) as Parts
  const { session, wholes } = partsOf(had)
  return {
    things: listFrom(things).flatMap(value => thingFrom(value) ?? []),
    own: isText(own) ? own : undefined,
    had: { session: isText(session) ? session : undefined, wholes: listFrom(wholes).filter(isText) },
  }
}

function thingFrom(value: unknown): Thing | undefined {
  const { kind, path, address, url, piece } = partsOf(value)
  if (kind === 'file' && isText(path) && isText(address)) return { kind, path, address }
  if (kind === 'site' && isText(url)) return { kind, url }
  const { origin, text, where } = partsOf(piece)
  const from = originFrom(origin)
  if (kind !== 'piece' || from === undefined || !isText(text)) return undefined
  const at = whereFrom(where)
  return { kind, piece: { origin: from, text, ...at === undefined ? {} : { where: at } } }
}

function originFrom(value: unknown): Origin | undefined {
  const { kind, path, address, session, title } = partsOf(value)
  if (kind === 'file' && isText(path) && isText(address)) return { kind, path, address }
  if (kind === 'conversation' && isText(session) && isText(title)) return { kind, session, title }
  return kind === 'other' && isText(title) ? { kind, title } : undefined
}

function whereFrom(value: unknown): Where | undefined {
  const { kind, from, to, isAbout, sheet, range, heading } = partsOf(value)
  if (kind === 'lines' && isNumber(from) && isNumber(to)) return { kind, from, to, ...isAbout === true ? { isAbout } : {} }
  if (kind === 'pages' && isNumber(from) && isNumber(to)) return { kind, from, to }
  if (kind === 'cells' && isText(sheet) && isText(range)) return { kind, sheet, range }
  return kind === 'heading' && isText(heading) ? { kind, heading } : undefined
}
