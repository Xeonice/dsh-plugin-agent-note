/** What the notes page asks of its API, for tests. */
import assert from 'node:assert/strict'
import { join } from 'node:path'
import type { NoteChange, NoteList } from '../src/both/contract.ts'
import { setup } from './host.ts'

export async function startPage() {
  const host = await setup()
  const call = async (method: string, path: string, body?: object): Promise<{ status: number; body: Record<string, string> }> => {
    const response = await fetch(`${host.url}${path}`, { method, ...body === undefined ? {} : { body: JSON.stringify(body) } })
    return { status: response.status, body: await response.json() as Record<string, string> }
  }
  const ok = async (method: string, path: string, body?: object): Promise<Record<string, string>> => {
    const result = await call(method, path, body)
    assert.equal(result.status, 200, JSON.stringify(result.body))
    return result.body
  }
  const list = async (query = ''): Promise<NoteList> => await ok('GET', `/notes?q=${encodeURIComponent(query)}`) as unknown as NoteList
  const { library } = await list()
  return {
    ...host, call, ok, list, library,
    change: (change: NoteChange) => ok('POST', '/change', change),
    refuse: async (change: object) => (await call('POST', '/change', change)).body.code,
    /** Create one of the user's notes. */
    note: async (path: string, text: string) => {
      await ok('PUT', `/note?path=${encodeURIComponent(join(library, path))}`, { text })
      return join(library, path)
    },
  }
}
