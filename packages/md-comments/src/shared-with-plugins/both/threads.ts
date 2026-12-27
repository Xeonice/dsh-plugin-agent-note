/** Comments on Markdown and the rules both halves agree on: what a thread is, and whose turn it is in one. */
import type { Anchor } from '../../../../md-editor/src/shared-with-plugins/both/passages.ts'

/** A comment on a Markdown file, and what was said about it since. */
export interface Thread {
  /** Short, as agents repeat it, and not used twice in a file. */
  readonly id: string
  /** Not set for a comment on the whole file. */
  readonly passage?: Anchor
  readonly messages: readonly Message[]
  readonly resolved?: boolean
  /**
   * The conversation it was sent to last, with its first messages. The rest are still to be sent.
   * `again`: nobody has answered what the user said last in them, and it is to be sent once more.
   */
  readonly sent?: { readonly session: string; readonly messages: number; readonly again?: boolean }
}

export interface Message {
  readonly by: 'user' | 'agent'
  /** Milliseconds since the epoch. */
  readonly at: number
  readonly text: string
  /** Of an agent: the conversation it answers from. */
  readonly session?: string
  /** Of an agent: it did what the comment asks, it did not and says why, or it needs the user to decide. */
  readonly outcome?: Outcome
  /** Of an agent that did what the comment asks: the user has taken it back since. */
  readonly reverted?: boolean
  /** Answers to a question that the user can pick. */
  readonly options?: readonly string[]
}

export const OUTCOMES = ['changed', 'declined', 'question'] as const
export type Outcome = typeof OUTCOMES[number]

/** The last message of a thread that was sent. */
export interface SentUpTo {
  readonly id: string
  /** When the user wrote it. */
  readonly at: number
  /** Which one it was then. */
  readonly index: number
}

/** An answer of an agent in a thread. */
export interface AnswerIn {
  readonly id: string
  /** When the agent gave it. */
  readonly at: number
}

/** What the user can do to the comments on a file. */
export type ThreadChange =
  | { readonly kind: 'add'; readonly text: string; readonly passage?: Anchor }
  | { readonly kind: 'reply'; readonly id: string; readonly text: string }
  /** Say something else instead of a message that has not been sent. */
  | { readonly kind: 'edit'; readonly id: string; readonly text: string }
  | { readonly kind: 'resolve'; readonly id: string; readonly resolved: boolean }
  | { readonly kind: 'delete'; readonly id: string }
  /** A conversation has got these threads, up to these messages. */
  | { readonly kind: 'sent'; readonly session: string; readonly threads: readonly SentUpTo[] }
  /** What the user said last in these threads is to be sent once more, as nobody has answered it. */
  | { readonly kind: 'again'; readonly ids: readonly string[] }
  /** The user has taken back what agents say in these answers they have changed, or has undone that. */
  | { readonly kind: 'revert'; readonly answers: readonly AnswerIn[]; readonly reverted: boolean }
  /** Where threads are, now that the text around them has changed. */
  | { readonly kind: 'place'; readonly passages: Readonly<Record<string, Anchor>> }

/** Whether the user has said something in a thread that is still to be sent. */
export function isUnsent(thread: Thread): boolean {
  return thread.resolved !== true && thread.messages.slice(sentUpTo(thread)).some(({ by }) => by === 'user')
}

/** Whether a conversation has got the last message of a thread, though it may be sent once more. */
export function isGot({ messages, sent }: Thread): boolean {
  return messages.length <= (sent?.messages ?? 0)
}

/** How many messages of a thread come before what is to be sent. */
export function sentUpTo({ messages, sent }: Thread): number {
  return sent?.again === true ? messages.findLastIndex(({ by }) => by === 'agent') + 1 : sent?.messages ?? 0
}

/** Whether the user waits for an agent in a thread, which may not have got it yet. */
export function isUnanswered({ messages, resolved }: Thread): boolean {
  return resolved !== true && messages.at(-1)?.by === 'user'
}

/** Whether a conversation has got all the user said in a thread, and has not answered yet. */
export function isWithAgent(thread: Thread): boolean {
  return isUnanswered(thread) && !isUnsent(thread)
}

/** Whether it is the user's turn in a thread. */
export function isWaiting({ messages, resolved }: Thread): boolean {
  return resolved !== true && messages.at(-1)?.by === 'agent'
}

/** What a file, a page or the browser gave, as far as it is a passage. */
export function anchorFrom(value: unknown): Anchor | undefined {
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
