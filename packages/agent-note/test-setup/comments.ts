/** What a page and an agent do with the comments on a note, for tests. */
import { isUnsent, type Margin, type MarginChange, type MarginNow, type NoteList } from '../src/both/contract.ts'
import { lastOf, messageFor } from '../src/client/note-to-agent/message.ts'
import { zhTalk } from '../src/client/talk-locales.ts'
import { startAgent } from './agents.ts'

export async function startComments(last?: string) {
  const host = await startAgent(last)
  const fetched = async <T>(endpoint: string, query: Record<string, string> = {}, init?: { method: string; body: object }): Promise<T> => {
    const response = await fetch(`${host.url}/${endpoint}?${new URLSearchParams(query)}`, init && { method: init.method, body: JSON.stringify(init.body) })
    const body = await response.json() as T & { code?: string }
    if (!response.ok) throw Object.assign(new Error(String(response.status)), { code: body.code })
    return body
  }
  const margin = (path: string) => fetched<MarginNow>('margin', { path })
  const change = (path: string, body: MarginChange | object) => fetched<Margin & { id?: string }>('margin', { path }, { method: 'POST', body })
  return {
    ...host, fetched, margin, change,
    open: (path: string) => fetched<{ text: string; version: string }>('note', { path }),
    /**
     * What the user has still to send of the comments on a note goes to an agent.
     * @param isGoing - in the middle of a turn.
     * @returns what ends its turn.
     */
    send: async (path: string, id = 'a', text = '', isGoing = false): Promise<() => void> => {
      const threads = (await margin(path)).threads.filter(isUnsent)
      const message = messageFor({ path, title: 'A note', threads, text }, (key, params = {}) => zhTalk[key].replace(/\{(\w+)\}/g, (_, name: string) => String(params[name])))
      const done = await host.session(id).hears(message, 'user', isGoing)
      // The page only says so once the agent has begun.
      await change(path, { kind: 'sent', session: id, threads: lastOf(threads) })
      return done
    },
    /** What the note would say without what agents have changed for comments, once `expected` is true of that. */
    before: async (path: string, isExpected?: (before: string | undefined) => boolean): Promise<string | undefined> => {
      // Nobody waits for what is put down after a turn, or after one of dsh's own tools.
      for (let tries = 0; tries < 50 && isExpected?.((await margin(path)).before) === false; tries += 1) await new Promise(resolve => setTimeout(resolve, 10))
      return (await margin(path)).before
    },
    /** What the page does when the user has typed. */
    type: async (path: string, text: string) => {
      const { version } = await fetched<{ version: string }>('note', { path })
      return fetched<{ version: string }>('note', { path }, { method: 'PUT', body: { text, version } })
    },
    row: async (path: string) => (await fetched<NoteList>('notes')).notes.find(row => row.path === path),
  }
}
