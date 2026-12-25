/** The notes an agent has written, changed or answered in while it worked on one message, from what is on record of its calls. */
import type { ChatNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { ConversationNodeDefinition } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { readReply } from '../../both/replies.ts'
import { OUTCOMES, type Deed, type Outcome } from '../../both/contract.ts'
import { summaryOf } from '../../both/summary.ts'
import { isKeptByAgents } from '../library.ts'
import { isNoteTool, onRecord } from './note-call.ts'

/** One thing done to a note. */
export interface NoteDeed {
  readonly call: string
  readonly did: Deed
  readonly path: string
  /** Empty when it is not on record. */
  readonly title: string
  readonly from?: string
  /** How many times at once; once when it does not say. */
  readonly count?: number
}

declare module '@deepseek-ai/dsh-client-ui-chat/client' {
  interface ChatNodeDataMap {
    /** What an agent did to notes with one call. Shown at the end of the turn, and not where it happened. */
    'agent-note-deed': readonly NoteDeed[]
  }
}

const KIND = 'agent-note-deed'

/** The end of a call the agent has made itself, or in a program (`tool/ptc-dispatch`), as far as it matters here. */
interface CallEnd {
  readonly message?: { readonly source?: { readonly callId?: string }; readonly content?: unknown; readonly isError?: boolean }
  readonly subCallId?: string
  readonly meta?: unknown
}

/** What a finished call did to notes. */
function deedsOf({ type, data }: { readonly type: string; readonly data: unknown }): NoteDeed[] {
  if (type !== 'tool/result' && type !== 'tool/ptc-dispatch') return []
  const { message, subCallId, meta } = data as CallEnd
  const call = subCallId ?? message?.source?.callId
  if (call === undefined) return []
  const { did, path, title = '', from, count } = onRecord(meta)
  if (did === undefined || path === undefined) return builtInDeeds(call, meta)
  return [{ call, did, path, title, ...from === undefined ? {} : { from }, ...count === undefined ? {} : { count } }]
}

/** The same for dsh's own `write`, `edit` and `apply_patch`, which agents can use on their notes. A patch may change several. */
function builtInDeeds(call: string, meta: unknown): NoteDeed[] {
  const { path, operation, diffs } = (typeof meta === 'object' ? meta ?? {} : {}) as { readonly path?: unknown; readonly operation?: unknown; readonly diffs?: unknown }
  if (!Array.isArray(diffs)) return []
  if (operation === 'create' || operation === 'update') {
    return typeof path === 'string' && isKeptByAgents(path) ? [{ call, did: operation === 'create' ? 'wrote' : 'rewrote', path, title: '' }] : []
  }
  const paths = diffs.flatMap((diff: { readonly path?: unknown } | null) => typeof diff?.path === 'string' && isKeptByAgents(diff.path) ? [diff.path] : [])
  return [...new Set(paths)].map(path => ({ call, did: 'edited', path, title: '', count: paths.filter(item => item === path).length }))
}

/** What an agent asks of one of the tools for notes. */
interface Asked {
  readonly tool: string
  readonly input: { readonly [key: string]: unknown }
}

/**
 * A call that was made for the agent by another program, as `dsh-agy-link` does. It is on record as a call of something
 * else, which names the tool and what goes to it, and its result is what the tool replied and nothing more.
 */
function passedOn({ type, data }: { readonly type: string; readonly data: unknown }): Asked & { readonly call: string } | undefined {
  if (type !== 'tool/call') return undefined
  const { callId, name, arguments: written } = data as { readonly callId?: string; readonly name?: string; readonly arguments?: unknown }
  // Most calls are about something else, and what they say can be long.
  if (callId === undefined || name === undefined || isNoteTool(name) || typeof written !== 'string' || !written.includes('"note_')) return undefined
  try {
    const { tool, input } = JSON.parse(written) as { readonly tool?: unknown; readonly input?: unknown }
    return typeof tool !== 'string' || !isNoteTool(tool) || typeof input !== 'object' || input === null ? undefined : { call: callId, tool, input: input as Asked['input'] }
  } catch {
    return undefined
  }
}

/** The result of a call that has nothing on record but what was replied. */
function replied({ type, data }: { readonly type: string; readonly data: unknown }): { readonly call: string; readonly text: string } | undefined {
  if (type !== 'tool/result') return undefined
  const { message, meta } = data as CallEnd
  const [part, ...more] = message?.isError !== true && meta === undefined && Array.isArray(message?.content) ? message.content as { readonly type?: string; readonly text?: string }[] : []
  const call = message?.source?.callId
  return call === undefined || part?.type !== 'text' || part.text === undefined || more.length > 0 || readReply(part.text) === undefined ? undefined : { call, text: part.text }
}

/** What a call that was made for the agent did to a note. */
function deedIn(call: string, { tool, input }: Asked, text: string): NoteDeed[] {
  const reply = readReply(text)
  const [given, title] = [input.path, typeof input.content === 'string' ? summaryOf(input.content).title : '']
  const did = reply?.did !== 'answered' ? reply?.did : OUTCOMES.includes(input.outcome as Outcome) ? input.outcome as Outcome : undefined
  const path = reply?.path ?? (typeof given === 'string' && isAbsolute(given) ? given : undefined)
  if (reply === undefined || did === undefined || path === undefined || !BY_TOOL[tool]?.includes(did)) return []
  return [{
    call, did, path, title,
    ...typeof given === 'string' && (did === 'moved' || did === 'trashed' || did === 'restored') ? { from: given } : {},
    ...reply.count === undefined ? {} : { count: reply.count },
  }]
}

const isAbsolute = (path: string): boolean => /^(?:[\\/]|[a-z]:)/i.test(path)

const BY_TOOL: Partial<Record<string, readonly Deed[]>> = {
  note_write: ['wrote', 'rewrote'], note_edit: ['edited'], note_manage: ['moved', 'trashed', 'restored'], note_comment: ['asked', ...OUTCOMES],
}

interface CallState {
  /** Set for a call that was made for the agent. */
  readonly asked?: Asked
  readonly deeds: readonly NoteDeed[]
}

export const noteDeeds: ConversationNodeDefinition<CallState> = {
  kind: KIND,
  target: 'chat',
  match: (event) => {
    const start = deedsOf(event)[0] ?? passedOn(event)
    if (start !== undefined) return { id: start.call, role: 'start' }
    const end = replied(event)
    return end === undefined ? null : { id: end.call, role: 'update' }
  },
  start: (_context, { event }) => {
    const asked = passedOn(event)
    return { ...asked === undefined ? {} : { asked }, deeds: deedsOf(event) }
  },
  update: ({ state }, { event }) => {
    const end = replied(event)
    return end === undefined || state.asked === undefined ? state : { ...state, deeds: deedIn(end.call, state.asked, end.text) }
  },
  buildViewNode: ({ key, id, start, state }) => start === undefined || state === undefined || state.deeds.length === 0 ? null : {
    key, kind: KIND, id, target: 'chat', anchorSeq: start.event.seq, location: start.location, visibility: 'hidden', data: state.deeds,
  } satisfies ChatNode<typeof KIND>,
}

/** A note as a turn has left it. */
export interface TurnNote {
  readonly path: string
  readonly title: string
  /** How often each thing was done to it. */
  readonly did: Partial<Record<Deed, number>>
}

/** The notes of a turn, as they are at its end, in the order the agent got to them. */
export function notesOf(deeds: readonly NoteDeed[]): TurnNote[] {
  const notes = new Map<string, TurnNote>()
  for (const { did, path, title, from, count = 1 } of deeds) {
    if (did !== 'moved' && did !== 'trashed' && did !== 'restored') {
      const known = notes.get(path)
      notes.set(path, { path, title: title || known?.title || '', did: { ...known?.did, [did]: (known?.did[did] ?? 0) + count } })
      continue
    }
    // Agents may give a path from the root of the workspace, or from where they are.
    const old = [...notes.keys()].find(item => item === from || from !== undefined && item.endsWith(`/${from.replace(/^\.\//, '')}`))
    const { trashed, ...before } = old === undefined ? {} : notes.get(old)!.did
    if (old !== undefined) notes.delete(old)
    // Nobody misses a note that was not there before the turn, and one that is back has not been away.
    if (did === 'trashed' && before.wrote !== undefined) continue
    const now = trashed !== undefined && did === 'restored' ? before : { ...before, [did]: 1 }
    if (Object.keys(now).length > 0) notes.set(path, { path, title, did: now })
  }
  return [...notes.values()]
}
