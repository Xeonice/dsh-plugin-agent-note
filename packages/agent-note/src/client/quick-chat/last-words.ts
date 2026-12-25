/** What the agent of a conversation has said or done last, as the message box shows it in one line. */
import type { ChatSnapshot, ToolCallBlock } from '@deepseek-ai/dsh-client-ui-chat/client'
import { cut, linesOf } from '../../both/summary.ts'
import { isNoteTool } from '../in-conversations/note-call.ts'

/** More than the box has room for. */
const MOST = 400

export interface LastWords {
  /** Without Markdown's marks. Empty before the agent has said anything to the last message. */
  readonly text: string
  /** Of an agent at work: what it does with a note, when it has said nothing since. */
  readonly call?: ToolCallBlock
  /** Of one that is done: the user has stopped it, or its answer was too long. */
  readonly end?: 'stopped' | 'cut'
  /** Why it could not go on. The message is empty when nobody knows, and dsh has words of its own for some codes. */
  readonly failure?: { readonly message: string; readonly code?: string }
}

type Chat = Pick<ChatSnapshot, 'timeline'> & { readonly legacy: Pick<ChatSnapshot['legacy'], 'nodes' | 'partial' | 'runningCalls'> }

/**
 * @param isRunning - whether there may be more to come.
 * @param plain - reads Markdown as text in one line.
 */
export function lastWords({ legacy: { nodes, partial, runningCalls }, timeline }: Chat, isRunning: boolean, plain = (markdown: string): string => linesOf(markdown).join(' ')): LastWords {
  const said = partial === null ? '' : textOf(partial.blocks, plain)
  if (said !== '') return { text: said }
  const running = isRunning ? runningCalls.map(withNote).findLast(call => call !== undefined) : undefined
  if (running !== undefined) return { text: '', call: running }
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
      const call = isRunning && !isPast ? withNote(node) : undefined
      if (call !== undefined) return { text: '', call }
      isPast = true
    }
    if (node.kind !== 'assistant') continue
    if (node.interrupted === true) end = 'stopped'
    text = textOf(node.blocks, plain)
    if (text !== '' || node.interrupted === true) break
  }
  return { text, ...isRunning || end === undefined ? {} : { end }, ...isRunning || failure === undefined ? {} : { failure } }
}

/** The call if it is about a note, or the last one of those it has made. */
function withNote(call: ToolCallBlock): ToolCallBlock | undefined {
  return isNoteTool(call.name) ? call : call.subCalls.map(withNote).findLast(inner => inner !== undefined)
}

function textOf(blocks: NonNullable<Chat['legacy']['partial']>['blocks'], plain: (markdown: string) => string): string {
  const text = blocks.map(block => block.kind === 'text' ? plain(block.text) : '').filter(text => text !== '').join(' ')
  return text.length > MOST ? `${cut(text, MOST)}…` : text
}
