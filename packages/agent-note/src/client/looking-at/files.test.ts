/** One file has one path, however it is named. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sessionFileAddress } from '@deepseek-ai/dsh-util-workspace-path'
import { fileAt, fileOf, type Files } from './files.ts'

/** @param known - where dsh says the files are that are open, by their address. */
const filesWith = (known: Readonly<Record<string, string>> = {}): Files => ({
  resources: { source: (address: string) => ({ getSnapshot: () => address in known ? { status: 'live', value: { absolutePath: known[address] } } : { status: 'idle' }, subscribe: () => () => {} }) },
  sessions: { list: { getSnapshot: () => ({ byId: { one: { cwd: '/work' }, moved: { cwd: '/work' } }, projectionsBySession: { moved: { values: { workingDirectory: '/work/tree' } } } }), subscribe: () => () => {} } },
}) as unknown as Files

test('a file is where dsh found it', () => {
  const address = sessionFileAddress('one', '/tmp/link/a.ts')
  assert.deepEqual(fileAt(address, filesWith({ [address]: '/private/tmp/there/a.ts' })), { kind: 'file', path: '/private/tmp/there/a.ts', address })
  assert.equal(fileAt(address, filesWith())?.path, '/tmp/link/a.ts')
})

test('a path that begins where the conversation works is said as a whole', () => {
  const address = 'dsh-resource://file/session/one/src/a.ts'
  assert.equal(fileAt(address, filesWith())?.path, '/work/src/a.ts')
  assert.equal(fileOf('one', 'src/b c.ts', filesWith())?.path, '/work/src/b c.ts')
  assert.equal(fileOf('moved', 'src/a.ts', filesWith())?.path, '/work/tree/src/a.ts')
})

test('nothing is made up for what is no file, or for one that nobody knows the place of', () => {
  assert.equal(fileAt('sidebar://terminal/1', filesWith()), undefined)
  assert.equal(fileAt('dsh-resource://file/session/gone/src/a.ts', filesWith()), undefined)
})
