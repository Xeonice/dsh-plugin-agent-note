/** What the agent of a conversation has said or done last, as the message box shows it in one line. */
import type { ChatSnapshot, ToolCallBlock } from '@deepseek-ai/dsh-client-ui-chat/client'
import { cut } from '../../../../md-comments/src/shared-with-plugins/both/lines.ts'

/** More than the box has room for. */
const MOST = 400

/** Puts into words what is in a conversation, by whoever knows more about it than dsh does. */
export interface Reading {
  /** The text of a Markdown document in one line, without its marks. */
  readonly plain: (markdown: string) => string
  /** What an agent is doing with a call, said while it does. Undefined for one there is nothing to say about. */
  readonly doing: (call: ToolCallBlock) => string | undefined
}

export interface LastWords {
  /** Without Markdown's marks. Empty before the agent has said anything to the last message. */
  readonly text: string
  /** Of an agent at work: what it does, when it has said nothing since. */
  readonly doing?: string
  /** Of one that is done: the user has stopped it, or its answer was too long. */
  readonly end?: 'stopped' | 'cut'
  /** Why it could not go on. The message is empty when nobody knows, and dsh has words of its own for some codes. */
  readonly failure?: { readonly message: string; readonly code?: string }
}

type Chat = Pick<ChatSnapshot, 'timeline'> & { readonly legacy: Pick<ChatSnapshot['legacy'], 'nodes' | 'partial' | 'runningCalls'> }

/**
 * @param isRunning - whether there may be more to come.
 */
export function lastWords({ legacy: { nodes, partial, runningCalls }, timeline }: Chat, isRunning: boolean, { plain, doing }: Reading): LastWords {
  /** Of a call, or of the last one of those it has made that there is something to say about. */
  const doingIn = (call: ToolCallBlock): string | undefined => doing(call) ?? call.subCalls.map(doingIn).findLast(inner => inner !== undefined)
  const said = partial === null ? '' : textOf(partial.blocks, plain)
  if (said !== '') return { text: said }
  const running = isRunning ? runningCalls.map(doingIn).findLast(said => said !== undefined) : undefined
  if (running !== undefined) return { text: '', doing: running }
  /** Whether it is at something else by now than what comes before. */
  let isPast = runningCalls.length > 0
  let text = ''
  let failure: LastWords['failure']
  // An agent that is stopped while a tool runs has said all of what it was saying, so the turn is what tells.
  let end: LastWords['end'] = timeline.turns.get(timeline.turnOrder.at(-1) ?? -1)?.end?.data.reason.kind === 'aborted' ? 'stopped' : undefined
  for (const node of [...nodes].reverse()) {
    // What was said before is the answer to something else.
    if (node.kind === 'user' || node.kind === 'steering') break
    if (node.kind === 'turn-error') failure ??= { message: node.message, ...node.code === undefined ? {} : { code: node.code } }
    if (node.kind === 'turn-max-tokens') end ??= 'cut'
    if (node.kind === 'tool-result') {
      const done = isRunning && !isPast ? doingIn(node) : undefined
      if (done !== undefined) return { text: '', doing: done }
      isPast = true
    }
    if (node.kind !== 'assistant') continue
    if (node.interrupted === true) end = 'stopped'
    text = textOf(node.blocks, plain)
    if (text !== '' || node.interrupted === true) break
  }
  return { text, ...isRunning || end === undefined ? {} : { end }, ...isRunning || failure === undefined ? {} : { failure } }
}

function textOf(blocks: NonNullable<Chat['legacy']['partial']>['blocks'], plain: (markdown: string) => string): string {
  const text = blocks.map(block => block.kind === 'text' ? plain(block.text) : '').filter(text => text !== '').join(' ')
  return text.length > MOST ? `${cut(text, MOST)}…` : text
}
