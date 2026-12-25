/** Conversations that messages are sent to, for tests. */
import { Conversations, SendError, type Services } from '../src/client/sending/conversation.ts'

export interface Row { readonly running?: boolean; readonly archived?: boolean; readonly removed?: boolean; readonly openState?: string; /** How often its answer gets lost, though it has the message. */ silent?: number; readonly refuses?: string }

/** As much of dsh as sending needs, with the rules it has for that. */
export function dsh(rows: Record<string, Row>) {
  let phase = 'ready'
  const listeners = new Set<() => void>()
  const got: string[] = []
  const requests = new Set<string>()
  const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
  const services = {
    sessions: {
      list: { getSnapshot: () => ({ phase, byId: phase === 'ready' ? rows : {} }), subscribe },
      binding: (id: string) => rows[id],
      using: async (id: string, _options: unknown, run: (reference: unknown) => Promise<unknown>) => {
        const row = rows[id]!
        const session = {
          getSnapshot: () => ({ removed: row.removed ?? false, openState: row.openState ?? 'open', running: row.running ?? false }),
          prompt: async ([{ text }]: [{ text: string }], mode: string, _signal: undefined, request: string) => {
            if (row.refuses !== undefined) return { ok: false, error: { message: row.refuses } }
            // It takes the same request only once.
            if (!requests.has(request)) got.push(`${mode} ${id}: ${text}`)
            requests.add(request)
            if ((row.silent ?? 0) === 0) return { ok: true, value: { accepted: true } }
            row.silent! -= 1
            return { ok: false, error: { message: 'no answer' } }
          },
        }
        return run({ ready: Promise.resolve({ session }) })
      },
    },
    workspaces: { list: { getSnapshot: () => ({ phase, archivedSessionIds: Object.keys(rows).filter(id => rows[id]!.archived) }), subscribe } },
  }
  return { conversations: new Conversations(services as unknown as Services), got, become: (next: string) => { phase = next; for (const listener of [...listeners]) listener() } }
}

export const reasonOf = (reason: string) => (error: unknown): boolean => error instanceof SendError && error.reason === reason
