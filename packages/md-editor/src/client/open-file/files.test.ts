/** Where the pictures of a file are. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pathOf, pictureUrl } from './files.ts'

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
