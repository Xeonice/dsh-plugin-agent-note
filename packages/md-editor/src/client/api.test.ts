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
