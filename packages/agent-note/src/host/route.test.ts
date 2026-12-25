/** The page's API, and who may use it. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setup } from '../../test-setup/host.ts'
import { startPage } from '../../test-setup/pages.ts'

test('only the owner gets in, and a tab address is resolved to the note', async () => {
  const { call, ok, peer, session } = await startPage()
  const { path } = await session('a').write('plan', 'x')
  assert.equal((await ok('GET', '/locate?session=a&path=.dsh/notes/plan.md')).path, path)
  assert.equal((await ok('GET', `/locate?session=a&path=${encodeURIComponent(path)}`)).path, path)
  assert.equal((await call('GET', '/locate?session=unknown&path=x')).status, 404)
  assert.equal((await call('GET', '/nothing')).status, 404)
  assert.equal((await fetch(`${(await setup()).url}/change`, { method: 'POST', body: 'not json' })).status, 400)
  peer.principal.kind = 'viewer'
  assert.equal((await call('GET', '/notes')).status, 403)
})
