/** What the user has gathered to go with the next message from the box over the window. It is still there after a reload. */
import { MAX_PASSAGE, short } from '../../../../md-comments/src/shared-with-plugins/client/message.ts'
import { Store } from '../../../../md-comments/src/shared-with-plugins/client/store.ts'
import { recall, remember } from '../../../../md-comments/src/shared-with-plugins/client/stored.ts'
import type { InFront, Origin, Piece, Where } from '../looking-at/piece.ts'

/** Something as a whole, or a piece that the user has selected. */
export type Thing = InFront | { readonly kind: 'piece'; readonly piece: Piece }

/** Tells it from the others. The same thing has the same one each time, so nothing is there twice. */
export const idOf = (thing: Thing): string =>
  thing.kind === 'file' ? `file:${thing.path}` : thing.kind === 'site' ? `site:${thing.url}` : `piece:${JSON.stringify(thing.piece)}`

/** What it is, or what it is a piece of. */
export const sourceOf = (thing: Thing): InFront | Origin => thing.kind === 'piece' ? thing.piece.origin : thing

/** What the agent has with it as a whole. */
function wholeOf(thing: Thing): string {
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

const KEY = 'agent-notes.gathered'

export class GatheredStore extends Store<Gathered> {
  constructor() { super(gatheredFrom(recall<unknown>(KEY))) }

  protected override set(value: Gathered): void {
    remember(KEY, new Map(Object.entries(value)))
    super.set(value)
  }

  /** @returns the id it has in here. */
  add(thing: Thing): string {
    // More than that no message says, and a selection can be a whole file.
    const taken = thing.kind === 'piece' ? { ...thing, piece: { ...thing.piece, text: short(thing.piece.text.replace(/^\s*\n|\s+$/g, ''), MAX_PASSAGE) } } : thing
    const { things } = this.getSnapshot()
    const id = idOf(taken)
    if (!things.some(one => idOf(one) === id)) this.#put({ things: [...things, taken], own: undefined })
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

  /** The user puts the box away. Without a word about what has come by itself, that goes again: something else may be in front of them by the next time. */
  close({ hasMore, hasText }: Omit<Opening, 'session'>): void {
    const { things, own, had } = this.getSnapshot()
    if (hasMore || hasText || things.length !== 1 || idOf(things[0]!) !== own) return
    this.#put({ things: [], own: undefined, had: { ...had, wholes: had.wholes.filter(id => id !== own) } })
  }

  drop(id: string): void {
    this.#put({ things: this.getSnapshot().things.filter(thing => idOf(thing) !== id) })
  }

  /** A conversation has got these. What was added since then goes with the next message. */
  sent(gone: readonly Thing[], session: string): void {
    const { things, had } = this.getSnapshot()
    const ids = new Set(gone.map(idOf))
    this.#put({
      things: things.filter(thing => !ids.has(idOf(thing))),
      had: { session, wholes: [...new Set([...had.session === undefined || had.session === session ? had.wholes : [], ...gone.map(wholeOf)])] },
    })
  }

  #put(change: Partial<Gathered>): void { this.set({ ...this.getSnapshot(), ...change }) }
}

type Fields = Partial<Record<string, unknown>>

const fieldsOf = (value: unknown): Fields => typeof value === 'object' && value !== null ? value as Fields : {}
const listOf = (value: unknown): readonly unknown[] => Array.isArray(value) ? value : []
const isText = (value: unknown): value is string => typeof value === 'string'
const isNumber = (value: unknown): value is number => typeof value === 'number'

/** What the browser has kept can be from another version. */
function gatheredFrom(kept: readonly (readonly [string, unknown])[]): Gathered {
  const { things, own, had } = Object.fromEntries(kept) as Fields
  const { session, wholes } = fieldsOf(had)
  return {
    things: listOf(things).flatMap(value => thingFrom(value) ?? []),
    own: isText(own) ? own : undefined,
    had: { session: isText(session) ? session : undefined, wholes: listOf(wholes).filter(isText) },
  }
}

function thingFrom(value: unknown): Thing | undefined {
  const { kind, path, address, url, piece } = fieldsOf(value)
  if (kind === 'file' && isText(path) && isText(address)) return { kind, path, address }
  if (kind === 'site' && isText(url)) return { kind, url }
  const { origin, text, where } = fieldsOf(piece)
  const from = originFrom(origin)
  if (kind !== 'piece' || from === undefined || !isText(text)) return undefined
  const at = whereFrom(where)
  return { kind, piece: { origin: from, text, ...at === undefined ? {} : { where: at } } }
}

function originFrom(value: unknown): Origin | undefined {
  const { kind, path, address, session, title } = fieldsOf(value)
  if (kind === 'file' && isText(path) && isText(address)) return { kind, path, address }
  if (kind === 'conversation' && isText(session) && isText(title)) return { kind, session, title }
  return kind === 'other' && isText(title) ? { kind, title } : undefined
}

function whereFrom(value: unknown): Where | undefined {
  const { kind, from, to, isAbout, sheet, range, heading } = fieldsOf(value)
  if (kind === 'lines' && isNumber(from) && isNumber(to)) return { kind, from, to, ...isAbout === true ? { isAbout } : {} }
  if (kind === 'pages' && isNumber(from) && isNumber(to)) return { kind, from, to }
  if (kind === 'cells' && isText(sheet) && isText(range)) return { kind, sheet, range }
  return kind === 'heading' && isText(heading) ? { kind, heading } : undefined
}
