/** What the page takes from an answer of the Host, and what it does not. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HostApi } from './api.ts'

test('only a Host that knows the file can say that it is gone', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => answer)
  Object.assign(globalThis, { document: { baseURI: 'http://localhost/' } })
  t.after(() => { Reflect.deleteProperty(globalThis, 'document') })
  const io = new HostApi('/x/api').documentIo('file', {})
  let answer = Response.json({ code: 'FS_NOT_FOUND', message: '' }, { status: 404 })
  assert.equal(await io.read(), undefined)
  answer = new Response('Not Found', { status: 404 })
  await assert.rejects(io.read(), { status: 404, code: '' })
})

test('a last save is trusted to get there only where the Host is still there after the page, and it is short enough', (t) => {
  t.after(() => { Reflect.deleteProperty(globalThis, 'document') })
  const io = new HostApi('/x/api').documentIo('file', {})
  Object.assign(globalThis, { document: { baseURI: 'http://localhost/' } })
  assert.equal(io.outlasts?.('short', 'v1'), true)
  assert.equal(io.outlasts?.('long '.repeat(20_000), 'v1'), false)
  Object.assign(globalThis, { document: { baseURI: 'dsh-app://app/' } })
  assert.equal(io.outlasts?.('short', 'v1'), false)
})

test('a plugin can say more to its Host with each text that is saved, and that counts for how long it is', async (t) => {
  t.after(() => { Reflect.deleteProperty(globalThis, 'document') })
  Object.assign(globalThis, { document: { baseURI: 'http://localhost/' } })
  const sent: unknown[] = []
  t.mock.method(globalThis, 'fetch', async (_url: URL, { body, keepalive }: RequestInit) => {
    sent.push([JSON.parse(body as string), keepalive])
    return Response.json({ version: 'v2' })
  })
  const io = new HostApi('/x/api').documentIo('file', {}, (text, version) => version === 'v1' && text === 'short' ? undefined : { was: text })
  assert.equal(await io.write('short', 'v1'), 'v2')
  assert.equal(await io.write('text', undefined), 'v2')
  assert.deepEqual(sent, [[{ text: 'short', version: 'v1' }, true], [{ text: 'text', was: 'text' }, true]])
  assert.equal(io.outlasts?.('x'.repeat(40_000), 'v1'), false)
})
