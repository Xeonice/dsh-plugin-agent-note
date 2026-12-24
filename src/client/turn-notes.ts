/** The notes an agent has written, changed or answered in while it worked on one message, from what is on record of its calls. */
import type { ChatNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { ConversationNodeDefinition } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { Deed } from '../shared.ts'
import { isKeptByAgents, onRecord } from './note-call.ts'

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
  readonly message?: { readonly source?: { readonly callId?: string } }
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

export const noteDeeds: ConversationNodeDefinition<readonly NoteDeed[]> = {
  kind: KIND,
  target: 'chat',
  match: (event) => {
    const [deed] = deedsOf(event)
    return deed === undefined ? null : { id: deed.call, role: 'start' }
  },
  start: (_context, { event }) => deedsOf(event),
  update: ({ state }) => state,
  buildViewNode: ({ key, id, start, state }) => start === undefined || state === undefined ? null : {
    key, kind: KIND, id, target: 'chat', anchorSeq: start.event.seq, location: start.location, visibility: 'hidden', data: state,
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
