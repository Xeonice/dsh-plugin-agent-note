/** Which file a path means, and what may be done with it. */
import assert from 'node:assert/strict'
import { mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { setup } from '../../../test-setup/host.ts'

test('files outside the workspace can be read but not changed, also by a link or a path that leads out', async () => {
  const { base, root, get, put } = await setup()
  await mkdir(join(base, 'workspace-2'))
  for (const name of ['out.md', 'workspace-2/a.md']) await writeFile(join(base, name), 'out')
  await symlink(join(base, 'out.md'), join(root, 'link.md'))
  await symlink(base, join(root, 'up'))
  for (const path of [join(base, 'out.md'), '../out.md', 'link.md', 'up/out.md', join(base, 'workspace-2/a.md')]) {
    const { status, text, readOnly, version } = await get(path)
    assert.deepEqual([status, text, readOnly], [200, 'out', true], path)
    assert.deepEqual([(await put(path, { text: 'X', version })).code, (await put(path, { text: 'X' })).code], ['OUTSIDE', 'OUTSIDE'], path)
  }
  assert.equal((await put(join(base, 'new.md'), { text: 'X' })).code, 'OUTSIDE')
  assert.equal(await readFile(join(base, 'out.md'), 'utf8'), 'out')
  // A name that only looks like the way out is one of the workspace.
  await writeFile(join(root, '..a.md'), 'in')
  assert.equal((await get('..a.md')).readOnly, undefined)
})

test('a file that went away is made again behind the link it was opened by', async () => {
  const { base, root, get, put } = await setup()
  await writeFile(join(root, 'AGENTS.md'), 'one')
  await symlink('../AGENTS.md', join(root, 'docs/CLAUDE.md'))
  await symlink(join(base, 'gone.md'), join(root, 'out.md'))
  assert.equal((await get('docs/CLAUDE.md')).text, 'one')
  await rm(join(root, 'AGENTS.md'))
  assert.equal((await get('docs/CLAUDE.md')).status, 404)
  assert.equal((await put('docs/CLAUDE.md', { text: 'mine' })).status, 200)
  assert.equal(await readFile(join(root, 'AGENTS.md'), 'utf8'), 'mine')
  assert.equal((await get('docs/CLAUDE.md')).text, 'mine')
  // The way out stays closed.
  assert.equal((await put('out.md', { text: 'X' })).code, 'OUTSIDE')
})

test('only Markdown is read and saved, and links count for what they lead to', async () => {
  const { root, get, put } = await setup()
  await writeFile(join(root, 'a.txt'), 'x')
  await symlink(join(root, 'a.txt'), join(root, 'a.md'))
  for (const path of ['a.txt', 'a.md', '.md', 'docs']) {
    assert.deepEqual([(await get(path)).code, (await put(path, { text: 'X' })).code], ['NOT_MARKDOWN', 'NOT_MARKDOWN'], path)
  }
  for (const name of ['README.MD', 'b.markdown']) {
    await writeFile(join(root, name), 'x')
    assert.equal((await get(name)).status, 200, name)
  }
})
