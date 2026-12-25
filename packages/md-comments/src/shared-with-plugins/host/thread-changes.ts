/** What becomes of the comments on a file when the user or an agent does something to them, and how they are read from where they are kept. */
import { randomUUID } from 'node:crypto'
import { Passages, type Anchor } from '../../../../md-editor/src/shared-with-plugins/both/passages.ts'
import { Refusal } from '../../../../md-editor/src/shared-with-plugins/host/http.ts'
import { linesOf } from '../both/lines.ts'
import { OUTCOMES, isGot, isWaiting, isWithAgent, type Message, type Thread, type ThreadChange } from '../both/threads.ts'

/** How long a message can be, and an answer to pick. */
const MAX_TEXT = 10_000
const MAX_OPTION = 80
const MAX_OPTIONS = 4
/** More questions than this at a time are for the conversation. */
const MAX_QUESTIONS = 5

/** An answer of an agent to a comment. */
export type Answer = Pick<Message, 'text' | 'outcome' | 'options'> & { readonly session: string }

/** What the user does to the comments on a file. */
export function changeThreads(threads: readonly Thread[], change: ThreadChange, now = Date.now()): { threads: readonly Thread[]; id?: string } {
  switch (change.kind) {
    case 'add': {
      const id = newId(threads)
      const thread: Thread = { id, ...change.passage === undefined ? {} : { passage: anchorOf(change.passage) }, messages: [{ by: 'user', at: now, text: said(change.text) }] }
      return { threads: [...threads, thread], id }
    }
    case 'reply': return { threads: withThread(threads, change.id, thread => ({ ...reopened(thread), messages: [...thread.messages, { by: 'user', at: now, text: said(change.text) }] })) }
    case 'edit': return {
      threads: withThread(threads, change.id, (thread) => {
        const last = thread.messages.at(-1)
        if (last?.by !== 'user' || isGot(thread)) throw new Refusal(409, 'ALREADY_SENT', 'only what has not been sent can be changed')
        return { ...thread, messages: [...thread.messages.slice(0, -1), { ...last, at: now, text: said(change.text) }] }
      }),
    }
    case 'resolve': return { threads: withThread(threads, change.id, thread => change.resolved ? { ...thread, resolved: true } : reopened(thread)) }
    case 'delete': return { threads: threads.filter(({ id }) => id !== change.id) }
    case 'sent': {
      const last = new Map(change.threads.map(sent => [sent.id, sent]))
      const session = textOf(change.session)
      return {
        threads: threads.map((thread) => {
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
      }
    }
    case 'again': {
      if (!Array.isArray(change.ids)) throw new Refusal(400, 'BAD_REQUEST', 'ids is a list')
      // An answer may have come meanwhile.
      return { threads: threads.map(thread => thread.sent !== undefined && change.ids.includes(thread.id) && isWithAgent(thread) ? { ...thread, sent: { ...thread.sent, again: true } } : thread) }
    }
    case 'place': return { threads: threads.map(thread => Object.hasOwn(change.passages, thread.id) ? { ...thread, passage: anchorOf(change.passages[thread.id]!) } : thread) }
    default: throw new Refusal(400, 'BAD_REQUEST', 'no such change')
  }
}

/**
 * Answer a comment.
 * @param seen - what the agent has read of it, besides what was sent. The user may have said more since: that comes
 *   behind the answer, and is still to be sent.
 */
export function answerThread(threads: readonly Thread[], id: string, answer: Answer, seen: readonly Message[] = [], now = Date.now()): readonly Thread[] {
  return withThread(threads, id, (thread) => {
    if (thread.resolved === true) throw new Refusal(409, 'RESOLVED', `the user has closed comment "${id}"`)
    const { messages, sent } = thread
    // Whoever knows the id knows what the comment started with.
    const isNews = ({ by, at, text }: Message, index: number): boolean =>
      by === 'user' && index >= Math.max(1, sent?.messages ?? 0) && !seen.some(message => message.at === at && message.text === text)
    const known = messages.findIndex(isNews)
    const place = known === -1 ? messages.length : known
    return { ...thread, messages: messages.toSpliced(place, 0, messageOf(answer, now)), sent: { session: answer.session, messages: place + 1 } }
  })
}

/** Leave a question for the user. */
export function askInThreads(threads: readonly Thread[], question: Omit<Answer, 'outcome'>, passage: Anchor | undefined, now = Date.now()): { threads: readonly Thread[]; id: string } {
  if (threads.filter(thread => isWaiting(thread) && thread.messages[0]!.by === 'agent').length >= MAX_QUESTIONS) {
    throw new Refusal(409, 'TOO_MANY_QUESTIONS', `${MAX_QUESTIONS} questions here are waiting for the user already`)
  }
  const id = newId(threads)
  const thread: Thread = {
    id,
    ...passage === undefined ? {} : { passage },
    messages: [messageOf({ ...question, outcome: 'question' }, now)],
    sent: { session: question.session, messages: 1 },
  }
  return { threads: [...threads, thread], id }
}

/** The first place where a file says `passage`, both in Markdown; undefined when it does not. */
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

function withThread(threads: readonly Thread[], id: string, next: (thread: Thread) => Thread): Thread[] {
  if (!threads.some(thread => thread.id === id)) throw new Refusal(404, 'NO_COMMENT', `no comment "${id}" here`)
  return threads.map(thread => thread.id === id ? next(thread) : thread)
}

function reopened({ resolved: _, ...thread }: Thread): Thread {
  return thread
}

/** Short enough for an agent to repeat without a slip. */
function newId(threads: readonly Thread[]): string {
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

export function textOf(value: unknown): string {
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

/**
 * The threads in a file. Single parts that make no sense are left out, as the user could do nothing about them. Those
 * that only another version knows stay.
 */
export const readThreads = (value: unknown): Thread[] => list(value).flatMap(threadOf)

function threadOf(value: unknown): Thread[] {
  const { id, passage, messages, resolved, sent, ...rest } = (value ?? {}) as Partial<Record<keyof Thread, unknown>>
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
    ...rest,
  }]
}

function readMessage(value: unknown): Message[] {
  const { by, at, text, session, outcome, options, ...rest } = (value ?? {}) as Partial<Record<keyof Message, unknown>>
  if (by !== 'user' && by !== 'agent' || typeof at !== 'number' || typeof text !== 'string') return []
  const known = OUTCOMES.find(item => item === outcome)
  const choices = list(options).filter(option => typeof option === 'string')
  return [{ by, at, text, ...typeof session === 'string' ? { session } : {}, ...known === undefined ? {} : { outcome: known }, ...choices.length === 0 ? {} : { options: choices }, ...rest }]
}

const list = (value: unknown): unknown[] => Array.isArray(value) ? value : []
