/** What the page makes of a file's address, of the pictures in it, and of a refusal. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApiError, HostApi } from '../src/client/api.ts'
import { ConflictError } from '../src/client/document.ts'
import { failureText, reasonText } from '../src/client/failure.ts'
import { pathOf, pictureUrl } from '../src/client/files.ts'
import { en, zh, type EditorKey, type Translate } from '../src/client/locales.ts'

test('pictures are found beside the file', () => {
  const at = (address: string, path: string | undefined = '/ws/docs/a b.md'): string | null | undefined => {
    const url = pictureUrl('http://localhost/base/', path, address)
    return url && new URL(url).searchParams.get('path')
  }
  const cases: [string, string][] = [
    ['shot.png', '/ws/docs/shot.png'], ['./img/%E5%9B%BE%201.png', '/ws/docs/./img/图 1.png'], ['../x.png?raw=1#a', '/ws/docs/../x.png'], ['/abs/x.png', '/abs/x.png'], ['a%23b.png', '/ws/docs/a#b.png'],
  ]
  for (const [address, path] of cases) assert.equal(at(address), path, address)
  for (const address of ['', '#a', 'data:image/png;base64,AA', 'file:///etc/x.png', 'javascript:alert(1)', '100%.png']) assert.equal(at(address), undefined, address)
  assert.equal(pictureUrl('http://localhost/base/', undefined, 'shot.png'), undefined)
  assert.match(pictureUrl('http://localhost/base/', '/ws/a.md', 'x.png')!, /^http:\/\/localhost\/base\/api\/file\?/)
  assert.equal(at('x.png', 'C:\\ws\\a.md'), 'C:\\ws\\x.png')
  // Of a link there is only the address, which leads to the pictures when it has the whole path.
  assert.equal(at('x.png', pathOf('dsh-resource://file/session/s/%2Fws%2Fdocs%2FCLAUDE.md'.replaceAll('%2F', '/'))), '/ws/docs/x.png')
  assert.equal(at('x.png', pathOf('dsh-resource://file/session/s/docs/CLAUDE.md')), undefined)
})

test('a refusal is put into words, and what has no words of its own is quoted', () => {
  // Like dsh's: the key itself when there is no copy for it.
  const t: Translate = (key, params = {}) => (en[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) => String(params[name]))
  assert.equal(failureText(new ConflictError(), t), en['error.conflict'])
  assert.equal(reasonText(new ApiError(413, 'FS_TOO_LARGE', 'raw'), t), en['error.FS_TOO_LARGE'])
  assert.equal(reasonText(new ApiError(500, '', 'raw'), t), 'raw')
  assert.equal(failureText(new ApiError(500, 'INTERNAL', 'raw'), t), 'That did not work: raw')
  assert.equal(failureText('offline', t), 'That did not work: offline')
})

test('both languages say everything, with the same blanks', () => {
  const blanks = (text: string): string => [...text.matchAll(/\{\w+\}/g)].map(match => match[0]).sort().join()
  for (const [key, text] of Object.entries(zh)) assert.equal(blanks(en[key as EditorKey]), blanks(text), key)
})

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
