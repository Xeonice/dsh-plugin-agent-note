/**
 * The margins of the notes: comments, the answers to them, and what a note said before agents changed it. A margin is
 * a hidden file beside its note, so the note stays plain Markdown, and both move together with a folder.
 */
import { randomUUID } from 'node:crypto'
import { readFile, rename, rm } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { Refusal } from '../packages/md-editor/src/http.ts'
import { Passages, type Anchor } from '../packages/md-editor/src/client/editor/passages.ts'
import { ignoreMissing, replaceFile } from './files.ts'
import { OUTCOMES, isGot, isWaiting, isWithAgent, type Margin, type MarginChange, type Message, type Thread } from './shared.ts'
import { linesOf } from './summary.ts'

/** How long a message can be, and an answer to pick. */
const MAX_TEXT = 10_000
const MAX_OPTION = 80
const MAX_OPTIONS = 4
/** More questions than this at a time are for the conversation. */
const MAX_QUESTIONS = 5

/** A margin as it is in its file. */
export interface KeptMargin extends Margin {
  /** What the note said when `before` was made. The user has written the rest of what it says now with another editor. */
  readonly after?: string
}

const EMPTY: KeptMargin = { threads: [] }

/** An answer of an agent to a comment. */
export type Answer = Pick<Message, 'text' | 'outcome' | 'options'> & { readonly session: string }

/** Makes a margin of the one there is; the same one to leave it. An empty one takes no file. */
export type Next = (margin: KeptMargin) => KeptMargin | Promise<KeptMargin>

/** Changes a margin during a turn of its note. */
export type Update = (next: Next) => Promise<KeptMargin>

/** Where the margin of a note is kept. */
export const marginFile = (note: string): string => join(dirname(note), `.${basename(note)}.json`)

/** The note a margin belongs to, or undefined when the path is not one of a margin. */
export function noteOfMargin(path: string): string | undefined {
  const name = /^\.(.+\.md)\.json$/.exec(basename(path))?.[1]
  return name === undefined ? undefined : join(dirname(path), name)
}

export class Margins {
  /** Changes to a margin take turns, as each starts from what the last one left. */
  readonly #turns = new Map<string, Promise<unknown>>()
  /** The last one that nothing else may happen during. */
  #alone: Promise<unknown> = Promise.resolve()

  /** Read again each time: another dsh on the same home may have changed it. */
  async read(note: string): Promise<KeptMargin> {
    return await this.#kept(note) ?? EMPTY
  }

  /** @returns undefined when the file cannot be read as one. */
  async #kept(note: string): Promise<KeptMargin | undefined> {
    const text = await readFile(marginFile(note), 'utf8').catch(ignoreMissing)
    return text === undefined ? EMPTY : marginOf(text)
  }

  async update(note: string, next: Next): Promise<KeptMargin> {
    return this.during(note, update => update(next))
  }

  /** Do something to a note and its margin, with nobody seeing only one of them done. */
  async during<T>(note: string, run: (update: Update) => Promise<T>): Promise<T> {
    return this.#turn([note], () => run(next => this.#change(note, next)))
  }

  async #change(note: string, next: Next): Promise<KeptMargin> {
    const kept = await this.#kept(note)
    const margin = kept ?? EMPTY
    const changed = await next(margin)
    if (JSON.stringify(changed) === JSON.stringify(margin)) return margin
    // Such as one that git could not merge. The user can still take the comments from it.
    if (kept === undefined) await rename(marginFile(note), marginFile(note).replace(/json$/, `damaged-${Date.now()}`))
    if (changed.threads.length === 0 && Object.values(changed).filter(value => value !== undefined).length === 1) await rm(marginFile(note), { force: true })
    else await replaceFile(marginFile(note), `${JSON.stringify(changed, null, 2)}\n`)
    return changed
  }

  /**
   * Move a note with its margin, with nobody saving it halfway. Whatever is left of a note that was there before goes.
   * @param wanted - where to. Its margin is not to be changed either before the one of the note is there.
   * @param relocate - moves the note, and returns where it is now, as that place may be taken.
   * @param settle - does what is left to do where it is now.
   */
  async move(from: string, wanted: string, relocate: () => Promise<string>, settle: (to: string, update: Update) => Promise<void>): Promise<string> {
    return this.#turn([from, wanted], async () => {
      const to = await relocate()
      const data = await readFile(marginFile(from)).catch(ignoreMissing)
      if (data === undefined) await rm(marginFile(to), { force: true })
      else await replaceFile(marginFile(to), data)
      await rm(marginFile(from), { force: true })
      await settle(to, next => this.#change(to, next))
      return to
    })
  }

  /** Do something to a folder of notes, with none of them halfway through a change, or on its way there. */
  async alone<T>(run: () => Promise<T>): Promise<T> {
    const turn = Promise.all([this.#alone, ...this.#turns.values()]).then(run)
    this.#alone = turn.catch(() => {})
    return turn
  }

  async #turn<T>(notes: readonly string[], run: () => Promise<T>): Promise<T> {
    const turn = Promise.all([this.#alone, ...notes.map(note => this.#turns.get(note))]).then(run)
    const settled = turn.catch(() => {})
    for (const note of notes) this.#turns.set(note, settled)
    void settled.then(() => { for (const note of notes) if (this.#turns.get(note) === settled) this.#turns.delete(note) })
    return turn
  }
}

/** What the user does to a margin; seeing the changes of agents is up to the library, which knows the note. */
export function changeMargin(margin: KeptMargin, change: Exclude<MarginChange, { kind: 'accept' }>, now = Date.now()): { margin: KeptMargin; id?: string } {
  switch (change.kind) {
    case 'add': {
      const id = newId(margin)
      const thread: Thread = { id, ...change.passage === undefined ? {} : { passage: anchorOf(change.passage) }, messages: [{ by: 'user', at: now, text: said(change.text) }] }
      return { margin: { ...margin, threads: [...margin.threads, thread] }, id }
    }
    case 'reply': return withThread(margin, change.id, thread => ({ ...reopened(thread), messages: [...thread.messages, { by: 'user', at: now, text: said(change.text) }] }))
    case 'edit': return withThread(margin, change.id, (thread) => {
      const last = thread.messages.at(-1)
      if (last?.by !== 'user' || isGot(thread)) throw new Refusal(409, 'ALREADY_SENT', 'only what has not been sent can be changed')
      return { ...thread, messages: [...thread.messages.slice(0, -1), { ...last, at: now, text: said(change.text) }] }
    })
    case 'resolve': return withThread(margin, change.id, thread => change.resolved ? { ...thread, resolved: true } : reopened(thread))
    case 'delete': return { margin: { ...margin, threads: margin.threads.filter(({ id }) => id !== change.id) } }
    case 'sent': {
      const last = new Map(change.threads.map(sent => [sent.id, sent]))
      const session = textOf(change.session)
      return {
        margin: {
          ...margin,
          threads: margin.threads.map((thread) => {
            const { messages } = thread
            const upTo = last.get(thread.id)
            const count = messages.findLastIndex(({ by, at }) => by === 'user' && at === upTo?.at) + 1
            // What the user has changed since is not what was sent. An agent may have answered already.
            if (upTo === undefined || count === 0 || count <= (thread.sent?.messages ?? 0) && thread.sent?.again !== true) return thread
            // Such an answer was put before what it answers, as nobody had said yet that this was sent.
            const isBefore = count - 1 > upTo.index
            const quick = isBefore ? messages.slice(0, count).filter(({ by }) => by === 'agent').slice(upTo.index + 1 - count) : []
            const others = messages.slice(0, count).filter(message => !quick.includes(message))
            return { ...thread, messages: [...others, ...quick, ...messages.slice(count)], sent: { session, messages: count } }
          }),
          session,
        },
      }
    }
    case 'again': {
      if (!Array.isArray(change.ids)) throw new Refusal(400, 'BAD_REQUEST', 'ids is a list')
      return {
        margin: {
          ...margin,
          // An answer may have come meanwhile.
          threads: margin.threads.map(thread => thread.sent !== undefined && change.ids.includes(thread.id) && isWithAgent(thread) ? { ...thread, sent: { ...thread.sent, again: true } } : thread),
        },
      }
    }
    case 'place': return { margin: { ...margin, threads: margin.threads.map(thread => Object.hasOwn(change.passages, thread.id) ? { ...thread, passage: anchorOf(change.passages[thread.id]!) } : thread) } }
    case 'link': return {
      margin: {
        ...margin,
        ...change.session === undefined ? {} : { session: textOf(change.session) },
        ...change.source === undefined ? {} : { source: { session: textOf(change.source.session), title: textOf(change.source.title) } },
      },
    }
    default: throw new Refusal(400, 'BAD_REQUEST', 'no such change')
  }
}

/**
 * Answer a comment.
 * @param seen - what the agent has read of it, besides what was sent. The user may have said more since: that comes
 *   behind the answer, and is still to be sent.
 */
export function answerThread(margin: KeptMargin, id: string, answer: Answer, seen: readonly Message[] = [], now = Date.now()): KeptMargin {
  return withThread(margin, id, (thread) => {
    if (thread.resolved === true) throw new Refusal(409, 'RESOLVED', `the user has closed comment "${id}"`)
    const { messages, sent } = thread
    // Whoever knows the id knows what the comment started with.
    const isNews = ({ by, at, text }: Message, index: number): boolean =>
      by === 'user' && index >= Math.max(1, sent?.messages ?? 0) && !seen.some(message => message.at === at && message.text === text)
    const known = messages.findIndex(isNews)
    const place = known === -1 ? messages.length : known
    return { ...thread, messages: messages.toSpliced(place, 0, messageOf(answer, now)), sent: { session: answer.session, messages: place + 1 } }
  }).margin
}

/** Leave a question for the user. That the note is with another conversation, or is to be, is up to the user. */
export function askInMargin(margin: KeptMargin, question: Omit<Answer, 'outcome'>, passage: Anchor | undefined, now = Date.now()): { margin: KeptMargin; id: string } {
  if (margin.threads.filter(thread => isWaiting(thread) && thread.messages[0]!.by === 'agent').length >= MAX_QUESTIONS) {
    throw new Refusal(409, 'TOO_MANY_QUESTIONS', `${MAX_QUESTIONS} questions in this note are waiting for the user already`)
  }
  const id = newId(margin)
  const thread: Thread = {
    id,
    ...passage === undefined ? {} : { passage },
    messages: [messageOf({ ...question, outcome: 'question' }, now)],
    sent: { session: question.session, messages: 1 },
  }
  return { margin: { ...margin, threads: [...margin.threads, thread] }, id }
}

/** The first place where a note says `passage`, both in Markdown; undefined when it does not. */
export function passageIn(markdown: string, passage: string): Anchor | undefined {
  // As the page shows them, as that is where it is looked for.
  const [text, exact] = [linesOf(markdown).join('\n'), linesOf(passage).join('\n')]
  const from = exact === '' ? -1 : text.indexOf(exact)
  return from === -1 ? undefined : new Passages(text).describe({ from, to: from + exact.length })
}

function messageOf({ text, outcome, options = [], session }: Answer, at: number): Message {
  if (options.length > MAX_OPTIONS || options.some(option => option.trim() === '' || option.length > MAX_OPTION)) {
    throw new Refusal(400, 'BAD_OPTIONS', `there can be at most ${MAX_OPTIONS} options, of 1 to ${MAX_OPTION} characters each`)
  }
  return { by: 'agent', at, text: said(text), session, ...outcome === undefined ? {} : { outcome }, ...options.length === 0 ? {} : { options: options.map(option => option.trim()) } }
}

function withThread(margin: KeptMargin, id: string, next: (thread: Thread) => Thread): { margin: KeptMargin } {
  if (!margin.threads.some(thread => thread.id === id)) throw new Refusal(404, 'NO_COMMENT', `no comment "${id}" on this note`)
  return { margin: { ...margin, threads: margin.threads.map(thread => thread.id === id ? next(thread) : thread) } }
}

function reopened({ resolved: _, ...thread }: Thread): Thread {
  return thread
}

/** Short enough for an agent to repeat without a slip. */
function newId({ threads }: Margin): string {
  for (;;) {
    const id = randomUUID().slice(0, 4)
    if (!threads.some(thread => thread.id === id)) return id
  }
}

function said(value: unknown): string {
  const text = textOf(value).trim()
  if (text === '') throw new Refusal(400, 'EMPTY_COMMENT', 'a comment needs text')
  if (text.length > MAX_TEXT) throw new Refusal(413, 'COMMENT_TOO_LONG', `a comment can have at most ${MAX_TEXT} characters`)
  return text
}

function textOf(value: unknown): string {
  if (typeof value !== 'string') throw new Refusal(400, 'BAD_REQUEST', 'text expected')
  return value
}

function anchorOf(value: unknown): Anchor {
  const anchor = asAnchor(value)
  if (anchor === undefined) throw new Refusal(400, 'BAD_REQUEST', 'passage expected')
  return anchor
}

/** What a file or a page gave, as far as it is a passage. */
function asAnchor(value: unknown): Anchor | undefined {
  const { exact, prefix, suffix, heading, at, line, alike, original } = (value ?? {}) as Partial<Record<keyof Anchor, unknown>>
  if (typeof exact !== 'string' || typeof prefix !== 'string' || typeof suffix !== 'string' || typeof at !== 'number') return undefined
  return {
    exact, prefix, suffix, at,
    ...typeof heading === 'string' ? { heading } : {},
    ...isPair(line) ? { line } : {},
    ...typeof alike === 'number' ? { alike } : {},
    ...typeof original === 'string' ? { original } : {},
  }
}

const isPair = (value: unknown): value is readonly [number, number] => Array.isArray(value) && value.length === 2 && value.every(item => typeof item === 'number')

/** The margin in a file, or undefined when it is no JSON. Single parts that make no sense are left out, as the user could do nothing about them. */
function marginOf(text: string): KeptMargin | undefined {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return undefined
  }
  const { threads, before, after, session, source } = (value ?? {}) as Partial<Record<keyof KeptMargin, unknown>>
  const from = (source ?? {}) as Partial<Record<'session' | 'title', unknown>>
  return {
    threads: list(threads).flatMap(threadOf),
    ...typeof before === 'string' ? { before, ...typeof after === 'string' ? { after } : {} } : {},
    ...typeof session === 'string' ? { session } : {},
    ...typeof from.session === 'string' && typeof from.title === 'string' ? { source: { session: from.session, title: from.title } } : {},
  }
}

function threadOf(value: unknown): Thread[] {
  const { id, passage, messages, resolved, sent } = (value ?? {}) as Partial<Record<keyof Thread, unknown>>
  const said = list(messages).flatMap(readMessage)
  if (typeof id !== 'string' || said.length === 0) return []
  const anchor = asAnchor(passage)
  const { session, messages: count, again } = (sent ?? {}) as Partial<Record<'session' | 'messages' | 'again', unknown>>
  return [{
    id,
    ...anchor === undefined ? {} : { passage: anchor },
    messages: said,
    ...resolved === true ? { resolved } : {},
    ...typeof session === 'string' && typeof count === 'number' ? { sent: { session, messages: count, ...again === true ? { again } : {} } } : {},
  }]
}

function readMessage(value: unknown): Message[] {
  const { by, at, text, session, outcome, options } = (value ?? {}) as Partial<Record<keyof Message, unknown>>
  if (by !== 'user' && by !== 'agent' || typeof at !== 'number' || typeof text !== 'string') return []
  const known = OUTCOMES.find(item => item === outcome)
  const choices = list(options).filter(option => typeof option === 'string')
  return [{ by, at, text, ...typeof session === 'string' ? { session } : {}, ...known === undefined ? {} : { outcome: known }, ...choices.length === 0 ? {} : { options: choices } }]
}

const list = (value: unknown): unknown[] => Array.isArray(value) ? value : []
