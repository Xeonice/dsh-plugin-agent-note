/** Files are read and saved as they are, and nothing is saved over a change. */
import assert from 'node:assert/strict'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { setup } from '../test-setup/host.ts'

test('a file is saved byte for byte, whatever its line ends and its first bytes', async () => {
  const { root, get, put } = await setup()
  const file = join(root, 'docs/a.md')
  for (const text of ['# a\n', '\uFEFF# a\r\n\r\nb\r\n', 'no end', '', 'a\rb\r\n\n']) {
    await writeFile(file, text)
    const read = await get('docs/a.md')
    assert.deepEqual([read.status, read.text, read.readOnly], [200, text, undefined])
    const saved = await put('docs/a.md', { text: `${text}X`, version: read.version })
    assert.equal(saved.status, 200)
    assert.deepEqual(await readFile(file), Buffer.from(`${text}X`))
    // The version is that of what was saved, so the next save goes through as well.
    assert.equal((await put(file, { text, version: saved.version })).status, 200)
  }
})

test('nothing is saved over a change the user has not seen', async () => {
  const { root, get, put } = await setup()
  const file = join(root, 'a.md')
  await writeFile(file, 'one')
  const { version } = await get('a.md')
  await writeFile(file, 'from the agent')
  assert.equal((await put('a.md', { text: 'mine', version })).status, 409)
  // Without a version, a save only makes the file again that went away under the user's hands.
  assert.equal((await put('a.md', { text: 'mine' })).status, 409)
  assert.equal(await readFile(file, 'utf8'), 'from the agent')
  await rm(file)
  assert.equal((await put('a.md', { text: 'mine', version })).status, 409)
  assert.equal((await get('a.md')).status, 404)
  assert.equal((await put('a.md', { text: 'mine' })).status, 200)
  assert.equal(await readFile(file, 'utf8'), 'mine')
})
