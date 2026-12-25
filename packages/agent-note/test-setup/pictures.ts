/** Two pictures, and what a page does with them, for tests. */
import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { NoteChange, NoteList } from '../src/both/contract.ts'
import { setup } from './host.ts'

export const PNG = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.from('one')])

export const JPEG = Buffer.concat([Buffer.from('\xff\xd8\xff\xe0', 'latin1'), Buffer.from('two')])

export async function startPictures() {
  const host = await setup()
  const urlOf = (endpoint: string, query: Record<string, string> = {}): string => `${host.url}/${endpoint}?${new URLSearchParams(query)}`
  const ok = async (response: Response): Promise<Record<string, string>> => {
    const body = await response.json() as Record<string, string>
    assert.equal(response.status, 200, JSON.stringify(body))
    return body
  }
  const list = async (): Promise<NoteList> => await ok(await fetch(urlOf('notes'))) as unknown as NoteList
  const { library } = await list()
  return {
    ...host, list, library,
    change: async (change: NoteChange) => ok(await fetch(urlOf('change'), { method: 'POST', body: JSON.stringify(change) })),
    put: async (path: string, text: string) => { await ok(await fetch(urlOf('note', { path }), { method: 'PUT', body: JSON.stringify({ text }) })) },
    post: (path: string, data: Buffer) => fetch(urlOf('image', { path }), { method: 'POST', body: new Uint8Array(data) }),
    add: async (path: string, data: Buffer) => (await ok(await fetch(urlOf('image', { path }), { method: 'POST', body: new Uint8Array(data) }))).address!,
    get: (path: string, address: string) => fetch(urlOf('image', { path, address })),
    images: (shelf: string) => readdir(join(shelf, '.assets')).catch(() => []),
  }
}
