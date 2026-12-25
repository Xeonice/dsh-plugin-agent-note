/** What the library hears of notes that agents change with dsh's own file tools. */
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { test } from 'node:test'
import { startComments } from '../../../test-setup/comments.ts'

test('what agents change in their own notes counts once the user has opened them', async () => {
  const { agent, file, margin, open, session } = await startComments()
  const path = (await agent.write('plan', 'one two')).path
  await agent.edit(path, 'two', '2')
  assert.equal((await margin(path)).before, undefined)
  await open(path)
  await agent.edit(path, '2', 'II')
  assert.equal((await margin(path)).before, 'one 2')

  // dsh's own tools do not go through the library.
  const settled = async (expected: string | undefined): Promise<void> => {
    for (let tries = 0; tries < 50 && (await margin(file('other'))).before !== expected; tries += 1) await new Promise(resolve => setTimeout(resolve, 10))
    assert.equal((await margin(file('other'))).before, expected)
  }
  await agent.builtIn('.dsh/notes/other.md', 'one\r\ntwo\r\n')
  await agent.builtIn('.dsh/notes/other.md', { oldString: 'two', newString: '2' })
  await settled(undefined)
  await open(file('other'))
  await agent.builtIn('.dsh/notes/other.md', { oldString: 'one', newString: '1' })
  await settled('one\n2\n')
  await agent.builtIn('.dsh/notes/other.md', 'one\n2\n')
  await settled(undefined)
  // A change that does not happen is none, and what the user writes later is not the agent's.
  await assert.rejects(session('b').builtIn('.dsh/notes/other.md', { oldString: 'one', newString: '1' }))
  await writeFile(file('other'), 'by the user')
  await session('b').read(file('other'))
  await settled(undefined)
})
