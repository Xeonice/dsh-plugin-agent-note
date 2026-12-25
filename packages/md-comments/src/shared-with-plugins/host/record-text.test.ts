/** A record of comments that git has put its marks into. */
import assert from 'node:assert/strict'
import { readdir, writeFile } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { form, thread, user } from '../../../test-setup/record.ts'
import { code, texts, world } from '../../../test-setup/world.ts'
import { readRecord, recordOf } from '../../host/disk/record.ts'
import { isUnsent, type Message, type Thread } from '../both/threads.ts'

const agent = (at: number, text: string): Message => ({ by: 'agent', at, text, session: 's', outcome: 'changed' })

describe('a record git could not merge', () => {
  /** Both sides go on from the same two comments. */
  const merged = async (mine: (threads: readonly Thread[]) => readonly Thread[], theirs: (threads: readonly Thread[]) => readonly Thread[], start: readonly Thread[]) => {
    const project = await world()
    const put = (threads: readonly Thread[]) => writeFile(recordOf(project.at('docs/plan.md')), form(...threads))
    await put(start)
    await project.sh('git init -q -b main; git add -A; git commit -qm start; git checkout -qb theirs')
    await put(theirs(start))
    await project.sh('git commit -qam theirs; git checkout -q main')
    await put(mine(start))
    await project.sh('git commit -qam mine; git merge -q --no-edit theirs || true')
    return project
  }

  it('has the comments of both sides, and the next change writes it clean', async () => {
    const start = [thread('a1', user(1, 'one'))]
    const { at, read, change, record, warnings } = await merged(all => [...all, thread('m1', user(2, 'mine'))], all => [...all, thread('t1', user(3, 'theirs'))], start)
    assert.match(await record('docs/plan.md'), /^<{7} /m)
    assert.deepEqual(texts(await read('docs/plan.md')), ['one', 'mine', 'theirs'])
    await change('docs/plan.md', { kind: 'add', text: 'after' })
    const text = await record('docs/plan.md')
    assert.deepEqual(texts(JSON.parse(text) as { threads: Thread[] }), ['one', 'mine', 'theirs', 'after'])
    assert.deepEqual([(await readdir(at('docs'))).length, warnings], [3, []], 'nothing was put aside')
  })

  it('has one comment with the messages of both in order of time, closed if either side has closed it', async () => {
    const start = [thread('a1', user(1, 'one'))]
    const { read } = await merged(
      ([first]) => [{ ...first!, messages: [...first!.messages, user(5, 'mine')] }],
      ([first]) => [{ ...first!, messages: [...first!.messages, user(3, 'theirs')], resolved: true }], start)
    assert.deepEqual((await read('docs/plan.md')).threads, [{ ...thread('a1', user(1, 'one'), user(3, 'theirs'), user(5, 'mine')), resolved: true }])
  })

  it('does not count as sent what was written on one side while the other was answered', async () => {
    const start = [{ ...thread('a1', user(1, 'one')), sent: { session: 's', messages: 1 } }]
    const { read } = await merged(
      ([first]) => [{ ...first!, messages: [...first!.messages, user(2, 'wait, not that one')] }],
      ([first]) => [{ ...first!, messages: [...first!.messages, agent(3, 'done')], sent: { session: 's2', messages: 2 } }], start)
    const [joined] = (await read('docs/plan.md')).threads
    assert.deepEqual(joined!.messages.map(({ text }) => text), ['one', 'wait, not that one', 'done'])
    assert.deepEqual([joined!.sent, isUnsent(joined!)], [{ session: 's2', messages: 1 }, true])
  })

  it('keeps the order of an answer that was put before what the agent had not seen', async () => {
    const start = [{ ...thread('a1', user(1, 'one'), agent(9, 'done'), user(4, 'and that')), sent: { session: 's', messages: 2 } }, thread('b1', user(1, 'other'))]
    const { read } = await merged(([first, other]) => [first!, { ...other!, resolved: true }], ([first, other]) => [{ ...first!, resolved: true }, other!], start)
    const { threads } = await read('docs/plan.md')
    assert.deepEqual(threads.map(({ id, resolved, sent, messages }) => [id, resolved, sent?.messages, messages.map(({ at }) => at)]), [['a1', true, 2, [1, 9, 4]], ['b1', true, undefined, [1]]])
  })

  it('is read with the common ancestor in it, and with the line ends of Windows', async () => {
    const { at, read } = await world()
    const [one, mine, theirs] = [thread('a1', user(1, 'one')), thread('m1', user(2, 'mine')), thread('t1', user(3, 'theirs'))].map(item => JSON.stringify(item))
    for (const end of ['\n', '\r\n']) {
      await writeFile(recordOf(at('docs/plan.md')), ['{"form":1,"view":1,"threads":[', '<<<<<<< HEAD', `${one},`, mine, '||||||| 1234567', one, '=======', `${one},`, theirs, '>>>>>>> theirs', ']}', ''].join(end))
      assert.deepEqual(texts(await read('docs/plan.md')), ['one', 'mine', 'theirs'])
      const { rest, isDamaged } = await readRecord(at('docs/plan.md'))
      assert.deepEqual([rest, isDamaged], [{ view: 1 }, false])
    }
  })

  it('is not merged when either side is from a later version', async () => {
    const { at, change } = await world()
    await writeFile(recordOf(at('docs/plan.md')), ['<<<<<<< HEAD', '{"form":1,"threads":[', '=======', '{"form":2,"threads":[', '>>>>>>> theirs', JSON.stringify(thread('a1', user(1, 'one'))), ']}'].join('\n'))
    await assert.rejects(change('docs/plan.md', { kind: 'add', text: 'two' }), code('NEWER_FORM'))
  })
})
