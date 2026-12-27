/** What the library hears of notes that agents change with dsh's own file tools. */
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { test } from 'node:test'
import { startComments } from '../../../test-setup/comments.ts'

test('what agents change with dsh\'s own tools counts like what they change with those for notes', async () => {
  const { agent, before, change, file, open, send, session } = await startComments()
  const [name, path] = ['.dsh/notes/other.md', file('other')]
  const settled = async (expected: string | undefined): Promise<void> => { assert.equal(await before(path, text => text === expected), expected) }
  await agent.builtIn(name, 'one\r\ntwo\r\n')
  // The workspace is known from then on.
  await agent.list()
  await agent.builtIn(name, { oldString: 'two', newString: '2' })
  assert.equal((await open(path)).text, 'one\r\n2\r\n')
  await settled(undefined)

  await change(path, { kind: 'add', text: 'a number, please' })
  const done = await send(path)
  await agent.builtIn(name, { oldString: 'one', newString: '1' })
  await settled('one\n2\n')
  // Its turn is over as soon as it has written this.
  await agent.builtIn(name, 'I\n2\n')
  done()
  await settled('one\n2\n')

  const again = await agent.hears('as it was')
  await agent.builtIn(name, 'one\n2\n')
  again()
  await settled(undefined)
  // A change that does not happen is none, and what the user writes later is not the agent's.
  await assert.rejects(session('b').builtIn(name, { oldString: 'one', newString: '1' }))
  await writeFile(path, 'by the user')
  await session('b').read(path)
  await settled(undefined)
})
