/** What a page and an agent do with the comments on a note, for tests. */
import type { Margin, MarginChange, MarginNow, NoteList } from '../src/both/contract.ts'
import { startAgent } from './agents.ts'

export async function startComments() {
  const host = await startAgent()
  const fetched = async <T>(endpoint: string, query: Record<string, string> = {}, init?: { method: string; body: object }): Promise<T> => {
    const response = await fetch(`${host.url}/${endpoint}?${new URLSearchParams(query)}`, init && { method: init.method, body: JSON.stringify(init.body) })
    const body = await response.json() as T & { code?: string }
    if (!response.ok) throw Object.assign(new Error(String(response.status)), { code: body.code })
    return body
  }
  return {
    ...host, fetched,
    open: (path: string) => fetched<{ text: string; version: string }>('note', { path }),
    margin: (path: string) => fetched<MarginNow>('margin', { path }),
    change: (path: string, body: MarginChange | object) => fetched<Margin & { id?: string }>('margin', { path }, { method: 'POST', body }),
    /** What the page does when the user has typed. */
    type: async (path: string, text: string) => {
      const { version } = await fetched<{ version: string }>('note', { path })
      return fetched<{ version: string }>('note', { path }, { method: 'PUT', body: { text, version } })
    },
    row: async (path: string) => (await fetched<NoteList>('notes')).notes.find(row => row.path === path),
  }
}
