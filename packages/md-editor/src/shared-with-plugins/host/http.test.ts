/** What is refused, and with which reason: files the editor could not hold, requests that make no sense, and anybody but the owner. */
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { setup } from '../../../test-setup/host.ts'
import { MAX_TEXT_BYTES } from '../both/markdown-files.ts'

test('what the editor could not hold is refused with a reason', async () => {
  const { root, peer, get, put } = await setup()
  await writeFile(join(root, 'big.md'), 'x'.repeat(MAX_TEXT_BYTES + 1))
  await writeFile(join(root, 'full.md'), '图'.repeat(MAX_TEXT_BYTES / 4))
  await writeFile(join(root, 'latin.md'), Buffer.from([0x61, 0xe9, 0x62]))
  await writeFile(join(root, 'zero.md'), 'a\0b')
  await mkdir(join(root, 'folder.md'))
  const refusals = Object.fromEntries(await Promise.all(['big', 'latin', 'zero', 'folder', 'none'].map(async name => [name, await get(`${name}.md`).then(({ status, code }) => `${status} ${code}`)])))
  assert.deepEqual(refusals, { big: '413 FS_TOO_LARGE', latin: '415 FS_NOT_TEXT', zero: '415 FS_NOT_TEXT', folder: '415 FS_NOT_REGULAR_FILE', none: '404 FS_NOT_FOUND' })
  // dsh and its agents take such a file for text, so the user should see what is in it.
  await writeFile(join(root, 'late.md'), `${'x'.repeat(9000)}\0`)
  assert.equal((await get('late.md')).status, 200)
  const { version } = await get('full.md')
  assert.equal((await put('full.md', { text: 'x'.repeat(MAX_TEXT_BYTES + 1), version })).code, 'FS_TOO_LARGE')
  assert.equal((await put('full.md', { text: 1, version })).status, 400)
  assert.equal((await get('full.md', { method: 'PUT', body: 'no json' })).status, 400)
  assert.equal((await get('full.md', {}, 'other')).code, 'NO_SESSION')
  assert.equal((await get('full.md', {}, 'a', 'other')).code, 'NO_ENDPOINT')
  assert.equal((await get('full.md')).version, version)
  peer.principal.kind = 'viewer'
  assert.deepEqual([(await get('full.md')).status, (await put('full.md', { text: 'X', version })).status], [403, 403])
})
