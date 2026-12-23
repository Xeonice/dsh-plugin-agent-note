/** The Host half with the real event system, local filesystem and HTTP; only dsh's other services are stand-ins. */
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import LocalFileSystem from '@deepseek-ai/dsh-fs-local'
import { apply } from '../src/index.ts'
import { API, MAX_TEXT_BYTES } from '../src/shared.ts'

type Handler = (request: IncomingMessage, response: ServerResponse, peer: object) => Promise<void>
interface Answer { status: number; text?: string; version?: string; readOnly?: boolean; code?: string }

const cleanups: (() => Promise<void>)[] = []
after(async () => { for (const cleanup of cleanups) await cleanup() })

async function setup() {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'md-editor-')))
  const root = join(base, 'workspace')
  await mkdir(join(root, 'docs'), { recursive: true })
  const ctx = new Context()
  const peer = { principal: { kind: 'owner' } }
  let handler: Handler | undefined
  const provide = (name: string, value: object): void => { ctx.provide(name as never, value as never) }
  provide('workspaceFiles', { scopeOf: async (id: string) => id === 'a' ? { workspaceRoot: root } : undefined })
  provide('webServer', { register: (route: { handler: Handler }) => { handler = route.handler; return () => {} } })
  await ctx.plugin(LocalFileSystem, {})
  apply(ctx)
  const server = createServer((request, response) => { void handler?.(request, response, peer) })
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
  cleanups.push(async () => {
    await ctx.fiber.dispose()
    server.closeAllConnections()
    server.close()
    await rm(base, { recursive: true, force: true })
  })
  const call = async (path: string, init: RequestInit = {}, session = 'a', endpoint = 'file'): Promise<Answer> => {
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${API}/${endpoint}?${new URLSearchParams({ session, path })}`, init)
    return { status: response.status, ...await response.json() as object }
  }
  return { base, root, peer, get: call, put: (path: string, body: object) => call(path, { method: 'PUT', body: JSON.stringify(body) }) }
}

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
