/** As much of dsh as sending to its conversations needs, for tests. */
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { WorkspaceSnapshot } from '@deepseek-ai/dsh-api-workspace-controller/client'
import { Talk, type Services } from '../src/client/sending/conversations.ts'
import type { Reference } from '../src/shared-with-plugins/client/written.ts'

export interface Row { id: string; blank?: boolean; running?: boolean; origin?: string; updatedAt?: number; workspace?: string; archived?: boolean; draft?: string; references?: readonly Reference[]; phase?: string; removed?: boolean; openState?: string; silent?: number; children?: string[]; parked?: string; projectionValues?: object; preset?: string; blind?: boolean; refuses?: { code: string; message: string; details?: unknown } }

/** With the rules it has for them. */
export function dsh(rows: Row[], workspaces: { id: string; path: string; title?: string }[] = [{ id: 'w', path: '/w' }]) {
  let phase = 'ready'
  const listeners = new Set<() => void>()
  const done: string[] = []
  const held = new Map<string, number>()
  const requests = new Set<string>()
  /** Who follows what is written in the message field of a conversation. */
  const writers = new Map<string, Set<() => void>>()
  /** Ways of working the user can choose from. */
  const presets = new Set(['standard', 'ptc'])
  /** Why no conversation can be started. */
  const trouble: { with?: Error } = {}
  const sessions = {
    list: {
      getSnapshot: () => ({ phase, ids: rows.map(({ id }) => id), byId: Object.fromEntries(rows.map(row => [row.id, { displayTitle: `about ${row.id}`, blank: false, running: false, updatedAt: 0, cwd: workspaces.find(({ id }) => id === (row.workspace ?? 'w'))?.path, ...row }])), projectionsBySession: Object.fromEntries(rows.map(({ id, children, parked }) => [id, { values: { ...children && { subagentCatalog: children.map(id => ({ id })) }, ...parked !== undefined && { inbox: { 'next-step': [{ source: { kind: parked } }], 'next-turn': [] } } } }])) }) as unknown as SessionListState,
      subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    },
    create: async ({ workspaceId, agentPreset }: { workspaceId: string; agentPreset?: string }) => {
      if (trouble.with !== undefined) {
        done.push('create fails')
        throw trouble.with
      }
      if (agentPreset !== undefined && !presets.has(agentPreset)) throw Object.assign(new Error('no such preset'), { rpcError: { code: 'agent-preset/not-found' } })
      const id = `new${rows.length}`
      rows.push({ id, blank: true, workspace: workspaceId, ...agentPreset === undefined ? {} : { preset: agentPreset } })
      done.push(`create ${id} in ${workspaceId}`)
      return id
    },
    retain: (id: string) => {
      held.set(id, (held.get(id) ?? 0) + 1)
      const row = rows.find(row => row.id === id)!
      const session = {
        getSnapshot: () => ({ removed: row.removed ?? false, openState: row.openState ?? 'open', running: row.running ?? false }),
        prompt: async (parts: ({ type: 'text'; text: string } | { type: 'image'; name: string } | { type: 'file'; receiptId: string })[], mode: string, _signal: undefined, request: string) => {
          if (row.refuses !== undefined) return { ok: false, error: row.refuses }
          if (row.blind === true && parts.some(({ type }) => type === 'image')) return { ok: false, error: { code: 'session/attachment-invalid', message: 'x', details: { reason: 'MODEL_DOES_NOT_SUPPORT_IMAGES' } } }
          // Its answer to a message can get lost, and it takes the same one only once.
          const isLost = (row.silent ?? 0) > 0
          row.silent = Math.max(0, (row.silent ?? 0) - 1)
          if (requests.has(request)) return { ok: true, value: { accepted: true } }
          requests.add(request)
          row.blank = false
          done.push(`${mode} ${id}: ${parts.map(part => part.type === 'text' ? part.text : part.type === 'file' ? `<${part.receiptId}>` : `[${part.name}]`).join(' ')}`)
          return isLost ? { ok: false, error: { code: 'transport', message: 'no answer', details: {} } } : { ok: true, value: { accepted: true } }
        },
        cancel: async () => {
          if (row.refuses !== undefined) return { ok: false, error: row.refuses }
          done.push(`cancel ${id}`)
          return { ok: true, value: undefined }
        },
        rename: async (name: string) => { done.push(`rename ${id}: ${name}`) },
      }
      return { sessionId: id, ready: Promise.resolve({ session }), release: () => { held.set(id, held.get(id)! - 1) } }
    },
    using: async (id: string, _options: unknown, run: (reference: unknown) => Promise<unknown>) => {
      const reference = sessions.retain(id)
      try { return await run(reference) } finally { reference.release() }
    },
    binding: (id: string) => (held.get(id) ?? 0) > 0 ? { ctx: id } : undefined,
  }
  const services = {
    sessions,
    workspaces: {
      list: {
        getSnapshot: () => ({ phase, items: workspaces.map(({ id, path, title = id }) => ({ workspaceId: id, path, title, sessionIds: rows.filter(({ workspace = 'w' }) => workspace === id).map(({ id }) => id) })), archivedSessionIds: rows.filter(({ archived }) => archived).map(({ id }) => id) }) as unknown as WorkspaceSnapshot,
        subscribe: sessions.list.subscribe,
      },
      initializeDefault: async () => undefined,
    },
    conversation: {
      input: {
        for: (id: string) => {
          const row = rows.find(row => row.id === id)!
          const told = writers.get(id) ?? new Set<() => void>()
          writers.set(id, told)
          const change = (now: Pick<Row, 'draft' | 'references' | 'phase'>): void => {
            Object.assign(row, now)
            for (const listener of [...told]) listener()
          }
          return {
            state: {
              getSnapshot: () => ({ draft: row.draft ?? '', occurrences: row.references?.map((reference, occurrenceId) => ({ ...reference, occurrenceId })) ?? [], attachmentIds: [], phase: row.phase ?? 'plain' }),
              subscribe: (listener: () => void) => { told.add(listener); return () => { told.delete(listener) } },
            },
            setDraft: (draft: string | { text: string; references: readonly Reference[] }) => { change(typeof draft === 'string' ? { draft, references: [] } : { draft: draft.text, references: draft.references }) },
            submit: () => {
              done.push(`submit ${id}: ${row.draft}`)
              change({ phase: 'submitting' })
              queueMicrotask(() => { change(row.refuses === undefined ? { draft: '', phase: 'plain' } : { phase: 'plain' }) })
            },
            addReferences: ([{ clipboardText }]: [{ clipboardText: string }]) => { row.draft = `${row.draft ?? ''}${clipboardText} `; return true },
            insertQuote: (text: string) => { row.draft = `${row.draft ?? ''}[${text}]`; return true },
            focus: () => { done.push(`focus ${id}`) },
          }
        },
      },
    },
    uiSession: { pendingInteractions: { getSnapshot: () => new Map(), subscribe: () => () => {} } },
    uiWorkspace: { openSession: (id: string) => { done.push(`open ${id}`) } },
  }
  return { talk: new Talk(services as unknown as Services), services, rows, presets, trouble, done, held, become: (next: string) => { phase = next; for (const listener of [...listeners]) listener() } }
}
export const state = ({ services }: ReturnType<typeof dsh>): [SessionListState, WorkspaceSnapshot] => [services.sessions.list.getSnapshot(), services.workspaces.list.getSnapshot()]
export const TWO = [{ id: 'w', path: '/w' }, { id: 'v', path: '/v' }]
