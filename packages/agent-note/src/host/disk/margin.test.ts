/** Comments on notes, the answers of agents, and what a note said before agents changed it. */
import assert from 'node:assert/strict'
import { access, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'
import { Passages } from '../../../../md-editor/src/shared-with-plugins/both/passages.ts'
import { startComments } from '../../../test-setup/comments.ts'
import { code } from '../../../test-setup/host.ts'
import { isUnsent, isWaiting, type Margin, type MarginNow, type Message, type Thread } from '../../both/contract.ts'
import { marginFile } from './margin.ts'

/** A margin without the version of its note. */
const plain = ({ version: _, ...margin }: MarginNow): Margin => margin

const passage = { exact: '30 分钟', prefix: '观察 ', suffix: '，', heading: '步骤', at: 0.5 }

test('a comment goes to an agent, which answers it, and the user closes it', async () => {
  const { agent, change, margin, mine, row } = await startComments()
  const path = await mine('plan.md', '# 计划\n\n观察 30 分钟，再发。\n')
  const { id, threads } = await change(path, { kind: 'add', passage, text: '  太短  ' })
  assert.equal(threads[0]!.messages[0]!.text, '太短')
  assert.ok(isUnsent(threads[0]!))
  const edited = (await change(path, { kind: 'edit', id, text: '太短，改成两小时' })).threads[0]!.messages[0]!
  assert.deepEqual((await row(path))?.unanswered, 1)

  const sent = await change(path, { kind: 'sent', session: 's1', threads: [{ id, at: edited.at, index: 0 }] })
  assert.deepEqual([sent.session, isUnsent(sent.threads[0]!)], ['s1', false])
  await assert.rejects(change(path, { kind: 'edit', id, text: 'x' }), code('ALREADY_SENT'))

  const { comments, left } = await agent.comment('list', path)
  assert.equal(left, 1)
  assert.deepEqual(comments, [{ id, passage: '30 分钟', heading: '步骤', turn: 'agent', messages: [{ by: 'user', text: '太短，改成两小时' }] }])
  assert.deepEqual(await agent.comment('reply', path, { id, outcome: 'question', text: '两小时还是一天？', options: ['两小时', '一天'] }), { path, title: '计划', left: 0 })
  assert.ok(isWaiting((await margin(path)).threads[0]!))
  assert.deepEqual([(await row(path))?.waiting, (await row(path))?.unanswered], [1, undefined])

  const answered = await change(path, { kind: 'reply', id, text: '一天' })
  assert.deepEqual([isUnsent(answered.threads[0]!), answered.threads[0]!.messages.at(-1)!.text], [true, '一天'])
  assert.equal((await agent.comment('list', path)).comments![0]!.messages.length, 3)
  await agent.comment('reply', path, { id, outcome: 'changed', text: '改成了一天' })
  assert.equal(isUnsent((await margin(path)).threads[0]!), false)
  await change(path, { kind: 'resolve', id, resolved: true })
  assert.deepEqual(await agent.comment('list', path), { path, title: '计划', comments: [], left: 0 })
  await assert.rejects(agent.comment('reply', path, { id, outcome: 'changed', text: 'x' }), code('RESOLVED'))
  await change(path, { kind: 'reply', id, text: '还是不对' })
  assert.equal((await agent.comment('list', path)).left, 1)
  assert.equal(await readFile(path, 'utf8'), '# 计划\n\n观察 30 分钟，再发。\n')
})

test('what the user adds while an agent works is still to be sent, and comes behind the answer', async () => {
  const { agent, change, margin, mine, session } = await startComments()
  const path = await mine('plan.md', 'text')
  const said = async (): Promise<unknown[]> => {
    const [thread] = (await margin(path)).threads
    return [thread!.messages.map(({ text }) => text), isUnsent(thread!)]
  }
  const { id, threads: [first] } = await change(path, { kind: 'add', text: 'too long' })
  await change(path, { kind: 'sent', session: 's', threads: [{ id, at: first!.messages[0]!.at, index: 0 }] })
  await agent.comment('list', path)
  await change(path, { kind: 'reply', id, text: 'and mention the canary' })
  assert.equal((await agent.comment('reply', path, { id, outcome: 'changed', text: 'shorter now' })).left, 1)
  assert.deepEqual(await said(), [['too long', 'shorter now', 'and mention the canary'], true])
  // Now it reads the rest as well, though nobody has sent it. Another conversation knows nothing of that.
  await agent.comment('list', path)
  await session('b').comment('reply', path, { id, outcome: 'question', text: 'which one?' })
  assert.deepEqual(await said(), [['too long', 'shorter now', 'which one?', 'and mention the canary'], true])
  assert.equal((await agent.comment('reply', path, { id, outcome: 'changed', text: 'mentioned' })).left, 0)
  assert.deepEqual(await said(), [['too long', 'shorter now', 'which one?', 'and mention the canary', 'mentioned'], false])
  // What it has read is not what the user says by now.
  await change(path, { kind: 'reply', id, text: 'fine' })
  await agent.comment('list', path)
  await change(path, { kind: 'edit', id, text: 'not fine' })
  await agent.comment('reply', path, { id, outcome: 'changed', text: 'good' })
  assert.deepEqual((await said())[1], true)
})

test('what makes no sense is refused', async () => {
  const { agent, change, library, mine } = await startComments()
  const path = await mine('plan.md', 'text')
  const { id } = await change(path, { kind: 'add', text: 'why?' })
  await assert.rejects(change(path, { kind: 'add', text: ' ' }), code('EMPTY_COMMENT'))
  await assert.rejects(change(path, { kind: 'add', text: 'x', passage: { exact: 1 } }), code('BAD_REQUEST'))
  await assert.rejects(change(path, { kind: 'reply', id: 'none', text: 'x' }), code('NO_COMMENT'))
  await assert.rejects(change(path, { kind: 'explode' }), code('BAD_REQUEST'))
  await assert.rejects(change(join(library, 'missing.md'), { kind: 'add', text: 'x' }), code('ENOENT'))
  await assert.rejects(change(join(library, '..', 'plan.md'), { kind: 'add', text: 'x' }), code('NOT_A_NOTE'))
  await assert.rejects(agent.comment('reply', path, { id, text: 'x' }), /reply takes path, id, outcome, text, and if needed options/)
  await assert.rejects(agent.comment('list', path, { id }), /list takes path/)
  await assert.rejects(agent.comment('reply', path, { id, outcome: 'question', text: 'x', options: ['1', '2', '3', '4', '5'] }), code('BAD_OPTIONS'))
})

test('what a page says about a note an agent has just moved is kept with it', async () => {
  const { agent, change, library, margin, mine } = await startComments()
  await mkdir(join(library, 'Work'))
  const path = await mine('Work/plan.md', 'text')
  const { id } = await change(path, { kind: 'add', text: 'why?' })
  const messages = (await margin(path)).threads[0]!.messages
  // Before the page hears of the first move, there is another.
  await agent.manage('rename_folder', { folder: 'Work', name: 'Job' })
  await agent.manage('move', { path: join(library, 'Job/plan.md'), folder: '' })
  await change(path, { kind: 'sent', session: 's', threads: [{ id: id!, index: 0, at: messages[0]!.at }] })
  assert.deepEqual((await margin(join(library, 'plan.md'))).threads[0]!.sent, { session: 's', messages: 1 })

  // While the note is on its way.
  const moving = agent.manage('move', { path: join(library, 'plan.md'), folder: 'Job' })
  await change(join(library, 'plan.md'), { kind: 'add', text: 'or this?' })
  const kept = (await moving).path!
  assert.deepEqual([(await margin(kept)).threads.length, (await readdir(library)).sort()], [2, ['Job']])
  await agent.manage('move', { path: kept, folder: '' })

  // Another note is there now.
  await mkdir(join(library, 'Work'))
  await mine('Work/plan.md', 'another')
  await change(path, { kind: 'add', text: 'and this?' })
  assert.deepEqual([(await margin(path)).threads.length, (await margin(join(library, 'plan.md'))).threads.length], [1, 2])
  await assert.rejects(change(join(library, 'never.md'), { kind: 'add', text: 'x' }), code('ENOENT'))

  // One that was written where another was is not that one, even when it is gone.
  const own = (await agent.write('plan', 'the old plan')).path
  await agent.manage('move', { path: own, folder: 'Job' })
  await agent.write('plan', 'a new plan')
  await rm(own)
  await assert.rejects(change(own, { kind: 'add', text: 'x' }), code('ENOENT'))
})

test('what a page says about a note that has moved never goes to another one', async () => {
  const { agent, change, file, library, margin, mine, open } = await startComments()
  await mkdir(join(library, 'Work'))
  const add = (path: string): Promise<unknown> => change(path, { kind: 'add', text: 'x' })
  const comments = async (path: string): Promise<number> => (await margin(path)).threads.length

  // It has moved twice, and there is another one halfway.
  const [first, halfway] = [(await agent.write('plan', 'the plan')).path, join(library, 'plan.md')]
  await agent.manage('move', { path: first, folder: '' })
  const { path: last } = await agent.manage('move', { path: halfway, folder: 'Work' })
  await agent.call('note_write', { path: halfway, content: 'another plan' })
  await add(first)
  assert.deepEqual([await comments(halfway), await comments(last!)], [0, 1])
  await agent.manage('trash', { path: halfway })
  await mine('Other/plan.md', 'one more')
  await agent.manage('move', { path: join(library, 'Other/plan.md'), folder: '' })
  await add(first)
  assert.deepEqual([await comments(halfway), await comments(last!)], [0, 2])

  // There was another one where it was first, which this plugin has not written itself.
  const writers = {
    builtIn: (path: string) => agent.builtIn(path, 'new'),
    // The page has shown it, or there would be nothing said about it.
    other: async (path: string) => { await writeFile(path, 'new'); await open(path) },
  }
  for (const [name, write] of Object.entries(writers)) {
    const { path } = await agent.write(name, 'old')
    const { path: kept } = await agent.manage('move', { path, folder: 'Work' })
    await write(file(name))
    await add(path)
    await rm(path)
    await assert.rejects(add(path), code('ENOENT'), name)
    assert.equal(await comments(kept!), 0, name)
  }
})

test('nothing that is said while a note moves gets lost', async () => {
  const { agent, change, fetched, library, margin, mine, root, row } = await startComments()
  const act = (body: object): Promise<{ path: string }> => fetched('change', {}, { method: 'POST', body })
  /** One after the other, so that some come right in the middle. */
  const adds = (path: string): Promise<unknown>[] => Array.from({ length: 8 }, async (_, after) => {
    await pause(after)
    await change(path, { kind: 'add', text: 'more' })
  })
  for (let round = 0; round < 30; round++) {
    // Its folder gets another name, while another note with a pin is on its way there.
    const [path, other] = [await mine('F/a.md', 'text'), await mine('b.md', 'text')]
    const [, closed] = [await change(path, { kind: 'add', text: 'first' }), await change(path, { kind: 'add', text: 'done' })]
    await change(other, { kind: 'add', text: 'first' })
    await act({ kind: 'pin', path: other, pinned: true })
    const [there] = await Promise.all([
      // Unless the folder has its other name already.
      act({ kind: 'move', path: other, folder: 'F' }).then(() => join(library, 'G/b.md'), () => other),
      ...adds(path),
      pause(round % 5).then(() => change(path, { kind: 'delete', id: closed.id })),
      pause(round % 6).then(() => act({ kind: 'renameFolder', folder: 'F', name: 'G' })),
    ])
    const now = join(library, 'G/a.md')
    assert.equal((await margin(now)).threads.length, 9)
    assert.deepEqual((await readdir(library)).filter(name => !name.startsWith('.') && !name.endsWith('.md')), ['G'])
    assert.deepEqual([(await margin(there)).threads.length, (await row(there))?.pinned], [1, true])
    await change(other, { kind: 'add', text: 'from a page that has not heard of it' })
    assert.equal((await margin(there)).threads.length, 2)

    // It comes back from the trash. What finds no note there yet is refused, and not lost.
    const { path: trashed } = await act({ kind: 'trash', path: now })
    const [, ...added] = await Promise.allSettled([act({ kind: 'restore', path: trashed }), ...adds(now)])
    assert.equal((await margin(now)).threads.length, 9 + added.filter(({ status }) => status === 'fulfilled').length)
    await act({ kind: 'trash', path: now })
    await act({ kind: 'trash', path: there })
    await rm(join(library, 'G'), { recursive: true, force: true })
    await rm(join(library, '.trash'), { recursive: true })

    // An agent has a question about it.
    const own = (await agent.write(`plan-${round}`, 'text')).path
    const asked = Promise.allSettled(Array.from({ length: 4 }, () => agent.comment('ask', own, { text: 'which?' })))
    await pause(round % 6)
    const { path: kept } = await act({ kind: 'move', path: own, folder: '' })
    const count = (await asked).filter(({ status }) => status === 'fulfilled').length
    assert.equal((await margin(kept)).threads.length, count)
    assert.deepEqual((await readdir(join(root, '.dsh/notes'))).filter(name => name.endsWith('.json')), [])
    await rm(kept)
    await rm(join(library, `.plan-${round}.md.json`), { force: true })
  }
})

test('comments go where their note goes', async () => {
  const { agent, change, fetched, library, margin, mine } = await startComments()
  const moved = async (body: object): Promise<string> => (await fetched<{ path: string }>('change', {}, { method: 'POST', body })).path
  await mkdir(join(library, 'Work'))
  let path = await mine('plan.md', 'text')
  await change(path, { kind: 'add', text: 'why?' })
  const said = async (): Promise<string | undefined> => (await margin(path)).threads[0]?.messages[0]!.text
  path = await moved({ kind: 'move', path, folder: 'Work' })
  assert.equal(await said(), 'why?')
  await moved({ kind: 'renameFolder', folder: 'Work', name: 'Job' })
  path = join(library, 'Job/plan.md')
  assert.equal(await said(), 'why?')
  path = await moved({ kind: 'trash', path })
  assert.equal(await said(), 'why?')
  await assert.rejects(change(path, { kind: 'add', text: 'x' }), code('IN_TRASH'))
  // Another note by that name has nothing to do with it.
  await mine('Job/plan.md', 'another')
  assert.deepEqual(plain(await margin(join(library, 'Job/plan.md'))), { threads: [] })
  path = await moved({ kind: 'restore', path })
  assert.deepEqual([path, await said()], [join(library, 'Job/plan-2.md'), 'why?'])
  await moved({ kind: 'deleteFolder', folder: 'Job' })
  const [first, second] = ['plan.md', 'plan-2.md'].map(name => join(library, '.trash/Job', name))
  await moved({ kind: 'purge', paths: [first, second] })
  assert.deepEqual(await readdir(join(library, '.trash/Job')), [])

  // An agent's note that is gone leaves nothing to the next one of its name.
  const own = (await agent.write('plan', 'one')).path
  await change(own, { kind: 'add', text: 'why?' })
  await moved({ kind: 'move', path: own, folder: '' })
  await agent.read(own)
  assert.deepEqual(plain(await margin((await agent.write('plan', 'two')).path)), { threads: [] })
})

test('what agents change in the user\'s notes for a comment can be seen and taken back until the user has seen it', async () => {
  const { agent, change, margin, mine, open, row, send, type } = await startComments()
  const path = await mine('plan.md', '# Plan\n\nWatch it for a week.\n\nThen go.\n')
  const { id } = await change(path, { kind: 'add', text: 'sooner' })
  await send(path)
  await agent.read(path)
  assert.equal((await row(path))?.changed, undefined)
  await agent.edit(path, 'a week', 'three days')
  assert.equal((await row(path))?.changed, true)
  assert.equal((await margin(path)).before, '# Plan\n\nWatch it for a week.\n\nThen go.\n')
  await agent.edit(path, 'Then go.', 'Then go slowly.')
  assert.equal((await margin(path)).before, '# Plan\n\nWatch it for a week.\n\nThen go.\n')

  // What the user writes since is in both.
  assert.equal((await margin(path)).version, (await open(path)).version)
  await type(path, '# The plan\n\nWatch it for three days.\n\nThen go slowly.\n\nDone.\n')
  assert.equal((await margin(path)).before, '# The plan\n\nWatch it for a week.\n\nThen go.\n\nDone.\n')
  // One of the two is taken back.
  await type(path, '# The plan\n\nWatch it for a week.\n\nThen go slowly.\n\nDone.\n')
  assert.equal((await margin(path)).before, '# The plan\n\nWatch it for a week.\n\nThen go.\n\nDone.\n')

  await assert.rejects(change(path, { kind: 'accept', version: 'older' }), code('NOT_LATEST'))
  assert.equal((await change(path, { kind: 'accept', version: (await open(path)).version })).before, undefined)
  assert.equal((await row(path))?.changed, undefined)
  await change(path, { kind: 'delete', id })
  assert.deepEqual(plain(await margin(path)), { threads: [], session: 'a' })
  // The rest is taken back as a whole.
  await agent.read(path)
  await agent.call('note_write', { path, content: 'all new' })
  assert.equal((await row(path))?.changed, true)
  await type(path, '# The plan\n\nWatch it for a week.\n\nThen go slowly.\n\nDone.\n')
  assert.deepEqual(plain(await margin(path)), { threads: [], session: 'a' })
})

test('what the user writes with another editor is the user\'s', async () => {
  const { agent, change, margin, mine, send, type } = await startComments()
  const path = await mine('plan.md', '# Plan\r\n\r\nWatch it for a week.\r\n')
  await change(path, { kind: 'add', text: 'sooner' })
  const done = await send(path)
  await agent.read(path)
  await agent.edit(path, 'a week', 'three days')
  // While an agent is at it, nobody could tell.
  done()
  const before = async (): Promise<string | undefined> => {
    const now = await margin(path)
    assert.equal('after' in now, false)
    return now.before
  }
  assert.equal(await before(), '# Plan\n\nWatch it for a week.\n')
  await writeFile(path, '# Plan\n\nWatch it for three days.\n\nWritten elsewhere.\n')
  assert.equal(await before(), '# Plan\n\nWatch it for a week.\n\nWritten elsewhere.\n')
  // Whether the user goes on here, or the agent does.
  await type(path, '# Plan\n\nWatch it for three days.\n\nWritten elsewhere.\n\nAnd here.\n')
  assert.equal(await before(), '# Plan\n\nWatch it for a week.\n\nWritten elsewhere.\n\nAnd here.\n')
  await writeFile(path, '# The plan\n\nWatch it for three days.\n\nWritten elsewhere.\n\nAnd here.\n')
  const doneAgain = await agent.hears('or four?')
  await agent.read(path)
  await agent.edit(path, 'three days', 'four days')
  doneAgain()
  assert.equal(await before(), '# The plan\n\nWatch it for a week.\n\nWritten elsewhere.\n\nAnd here.\n')
  // Taken back elsewhere, there is nothing left to see.
  await writeFile(path, '# The plan\n\nWatch it for a week.\n\nWritten elsewhere.\n\nAnd here.\n')
  assert.equal(await before(), undefined)
})

test('a passage comes back as the page has described it', async () => {
  const { change, margin, mine } = await startComments()
  const text = '观察 30 分钟，再放开。\n灰度百分之十，观察 30 分钟。\n观察 30 分钟，再放开。'
  const path = await mine('plan.md', text)
  const from = text.indexOf('30 分钟。')
  const described = { ...new Passages(text).describe({ from, to: from + 5 }), heading: 'Steps', original: 'an hour', alike: 0.5 }
  assert.ok(described.line)
  await change(path, { kind: 'add', text: 'x', passage: described })
  assert.deepEqual((await margin(path)).threads[0]!.passage, described)
})

test('a margin that was damaged is read as far as it makes sense', async () => {
  const { change, margin, mine } = await startComments()
  const path = await mine('plan.md', 'text')
  const beside = join(dirname(path), '.plan.md.json')
  await writeFile(beside, '<<<<<<< HEAD')
  assert.deepEqual(plain(await margin(path)), { threads: [] })
  // It is kept when another one takes its place.
  await change(path, { kind: 'add', text: 'x' })
  const kept = (await readdir(dirname(path))).filter(name => name.includes('damaged'))
  assert.equal(await readFile(join(dirname(path), kept[0]!), 'utf8'), '<<<<<<< HEAD')
  const good = { id: 'a', messages: [{ by: 'user', at: 1, text: 'why?' }] }
  await writeFile(beside, JSON.stringify({ threads: [1, null, {}, { id: 'b', messages: [{ by: 'x' }] }, good], before: 3, source: { session: 's' } }))
  assert.deepEqual(plain(await margin(path)), { threads: [good] })
  assert.equal((await change(path, { kind: 'add', text: 'and this' })).threads.length, 2)
})

test('comments that came along with a file from elsewhere in the workspace are those of the note', async () => {
  const { agent, change, margin, row, target } = await startComments()
  const { path } = await agent.write('plan', 'text')
  const [beside, brought] = [join(dirname(path), '.plan.md.json'), join(dirname(path), '.plan.md.comments')]
  const comment = (id: string, at: number): Thread => ({ id, messages: [{ by: 'user', at, text: 'why?' }] })
  const [first, second] = [comment('a', 1), comment('b', 2)]
  await writeFile(brought, JSON.stringify({ form: 1, threads: [first] }))
  assert.deepEqual(plain(await margin(path)), { threads: [first] })
  assert.equal((await row(path))?.unanswered, 1)
  await assert.rejects(agent.writeIntent(await target(brought)), /note_comment/)
  // They stay where they are until something changes.
  await access(brought)
  await agent.comment('reply', path, { id: 'a', outcome: 'changed', text: 'done' })
  await assert.rejects(access(brought), code('ENOENT'))
  assert.equal(JSON.parse(await readFile(beside, 'utf8')).threads[0].messages.length, 2)

  // It has comments of its own by now.
  await writeFile(brought, JSON.stringify({ form: 1, threads: [first, second] }))
  assert.deepEqual((await margin(path)).threads.map(({ id, messages }) => [id, messages.length]), [['a', 2], ['b', 1]])
  await assert.rejects(agent.manage('trash', { path }), code('UNANSWERED'))
  await change(path, { kind: 'resolve', id: 'b', resolved: true })
  await assert.rejects(access(brought), code('ENOENT'))
  assert.equal((await margin(path)).threads.length, 2)

  // Another version of that plugin, or git, has left something this one cannot tell.
  for (const [name, text] of [['newer', JSON.stringify({ form: 2, threads: [second] })], ['conflict', '<<<<<<< HEAD']] as const) {
    const { path: other } = await agent.write(name, 'text')
    const theirs = join(dirname(other), `.${name}.md.comments`)
    await writeFile(theirs, text)
    assert.deepEqual(plain(await margin(other)), { threads: [] })
    await change(other, { kind: 'add', text: 'x' })
    assert.equal(await readFile(theirs, 'utf8'), text)
  }
})

test('what was said about a file elsewhere is added to what was said about the note', async () => {
  const { agent, change, margin } = await startComments()
  const { path } = await agent.write('plan', 'text')
  const brought = join(dirname(path), '.plan.md.comments')
  const { id } = await change(path, { kind: 'add', text: 'why?' })
  const asked = (await margin(path)).threads[0]!
  const answer = { by: 'agent', at: asked.messages[0]!.at + 1, text: 'because', session: 's', outcome: 'declined' }
  const more = { by: 'user', at: asked.messages[0]!.at + 2, text: 'I see' }
  // It has gone on there, and another comment happens to have the same id.
  await writeFile(brought, JSON.stringify({ form: 1, threads: [{ ...asked, messages: [asked.messages[0], answer, more] }] }))
  assert.deepEqual((await margin(path)).threads.map(({ messages }) => messages.map(({ text }) => text)), [['why?', 'because', 'I see']])
  await change(path, { kind: 'resolve', id: id!, resolved: true })
  await assert.rejects(access(brought), code('ENOENT'))
  assert.equal((await margin(path)).threads[0]!.messages.length, 3)

  await writeFile(brought, JSON.stringify({ form: 1, threads: [{ id, messages: [{ by: 'user', at: 1, text: 'something else' }] }] }))
  const { threads } = await margin(path)
  assert.deepEqual(threads.map(({ messages }) => messages[0]!.text), ['why?', 'something else'])
  assert.equal(new Set(threads.map(({ id }) => id)).size, 2)
  const other = threads[1]!.id
  await change(path, { kind: 'reply', id: other, text: 'and this' })
  assert.deepEqual((await margin(path)).threads.map(({ id, messages }) => [id, messages.length]), [[id, 3], [other, 2]])
})

test('what came along and cannot be read as a whole is put aside, and what can be is there', async () => {
  const { agent, change, margin, row } = await startComments()
  const thread = (id: string, text: string): object => ({ id, messages: [{ by: 'user', at: 1, text }] })
  const [ours, theirs] = [thread('a', 'ours'), thread('b', 'theirs')].map(thread => JSON.stringify(thread))
  for (const [name, text, said] of [
    ['conflict', `{"form":1,"threads":[\n<<<<<<< HEAD\n${ours}\n=======\n${theirs}\n>>>>>>> x\n]}\n`, ['ours', 'theirs']],
    ['cut', `{"form":1,"threads":[\n${ours},\n{"id":"b","mess`, ['ours']],
    ['more', `{"form":1,"view":{"side":true},"threads":[\n${ours}\n]}\n`, ['ours']],
  ] as const) {
    const { path } = await agent.write(name, 'text')
    const brought = join(dirname(path), `.${name}.md.comments`)
    await writeFile(brought, text)
    assert.deepEqual((await margin(path)).threads.map(({ messages }) => messages[0]!.text), said, name)
    assert.equal((await row(path))?.unanswered, said.length, name)
    await assert.rejects(agent.manage('trash', { path }), code('UNANSWERED'), name)
    await change(path, { kind: 'add', text: 'new' })
    await assert.rejects(access(brought), code('ENOENT'))
    assert.equal((await margin(path)).threads.length, said.length + 1, name)
    const aside = (await readdir(dirname(path))).filter(file => file.startsWith(`.${name}.md.comments.damaged-`))
    // Nothing is missing after a clean merge of both sides.
    assert.deepEqual(await Promise.all(aside.map(file => readFile(join(dirname(path), file), 'utf8'))), name === 'conflict' ? [] : [text], name)
  }
})

test('comments only a later version can change keep an agent from deleting the note, and go with it for good', async () => {
  const { agent, fetched, margin } = await startComments()
  const { path } = await agent.write('plan', 'text')
  const brought = join(dirname(path), '.plan.md.comments')
  await writeFile(brought, JSON.stringify({ form: 2, threads: [{ id: 'a', messages: [{ by: 'user', at: 1, text: 'why?' }] }] }))
  assert.deepEqual((await margin(path)).threads, [])
  await assert.rejects(agent.manage('trash', { path }), code('UNANSWERED'))
  await access(brought)
  const trashed = await fetched<{ path: string }>('change', {}, { method: 'POST', body: { kind: 'trash', path } })
  await fetched('change', {}, { method: 'POST', body: { kind: 'purge', paths: [trashed.path] } })
  for (const folder of [dirname(path), dirname(trashed.path)]) assert.deepEqual((await readdir(folder)).filter(name => name.includes('plan')), [])
})

test('what a link beside a note leads to is neither read nor copied', { skip: process.platform === 'win32' }, async () => {
  const { agent, base, fetched, library, margin } = await startComments()
  const { path } = await agent.write('plan', 'text')
  const secret = join(base, 'secret')
  await writeFile(secret, JSON.stringify({ form: 1, threads: [{ id: 'a', messages: [{ by: 'user', at: 1, text: 'secret' }] }] }))
  await symlink(secret, join(dirname(path), '.plan.md.comments'))
  assert.deepEqual((await margin(path)).threads, [])
  await fetched('change', {}, { method: 'POST', body: { kind: 'move', path, folder: '' } })
  assert.deepEqual(await readdir(library), ['plan.md'])
  await access(secret)
})

test('a note can have a name that leaves no room for more hidden files', { skip: process.platform === 'win32' }, async () => {
  const { change, fetched, margin, mine } = await startComments()
  const path = await mine(`${'n'.repeat(245)}.md`, 'text')
  await change(path, { kind: 'add', text: 'x' })
  assert.equal((await margin(path)).threads.length, 1)
  const trashed = await fetched<{ path: string }>('change', {}, { method: 'POST', body: { kind: 'trash', path } })
  assert.equal((await margin(trashed.path)).threads.length, 1)
  await fetched('change', {}, { method: 'POST', body: { kind: 'purge', paths: [trashed.path] } })
  assert.deepEqual(await readdir(dirname(trashed.path)), [])
})

test('comments that came along with a file go where the note goes', async () => {
  const { agent, fetched, library, margin } = await startComments()
  const { path } = await agent.write('plan', 'text')
  const thread = { id: 'a', messages: [{ by: 'user', at: 1, text: 'why?' }] }
  await writeFile(join(dirname(path), '.plan.md.comments'), JSON.stringify({ form: 1, threads: [thread] }))
  const { path: moved } = await fetched<{ path: string }>('change', {}, { method: 'POST', body: { kind: 'move', path, folder: '' } })
  assert.equal(dirname(moved), library)
  assert.deepEqual(plain(await margin(moved)), { threads: [thread] })
  assert.deepEqual((await readdir(dirname(path))).filter(name => name.endsWith('.comments')), [])
})

test('comments made at the same time are all kept', async () => {
  const { change, margin, mine } = await startComments()
  const path = await mine('plan.md', 'text')
  await Promise.all(Array.from({ length: 20 }, (_, at) => change(path, { kind: 'add', text: `comment ${at}` })))
  const { threads } = await margin(path)
  assert.deepEqual([threads.length, new Set(threads.map(({ id }) => id)).size], [20, 20])
})

test('what the user says while their comments are sent is still to be sent', async () => {
  const { agent, change, margin, mine } = await startComments()
  const path = await mine('plan.md', 'text')
  const { id, threads: [thread] } = await change(path, { kind: 'add', text: 'two hours' })
  const { at } = thread!.messages[0]!
  const next = (): Promise<unknown> => new Promise(resolve => setTimeout(resolve, 2))
  await next()
  await change(path, { kind: 'edit', id, text: 'a day' })
  const sent = await change(path, { kind: 'sent', session: 's', threads: [{ id, at, index: 0 }, { id: 'gone', at, index: 0 }] })
  assert.deepEqual([sent.session, isUnsent(sent.threads[0]!)], ['s', true])
  const { at: now } = sent.threads[0]!.messages[0]!
  await next()
  await change(path, { kind: 'reply', id, text: 'or two' })
  assert.deepEqual((await change(path, { kind: 'sent', session: 's', threads: [{ id, at: now, index: 0 }] })).threads[0]!.sent, { session: 's', messages: 1 })
  // An agent was quicker with its answer than the page with this.
  await agent.comment('list', path)
  await agent.comment('reply', path, { id, outcome: 'changed', text: 'done' })
  await change(path, { kind: 'sent', session: 's', threads: [{ id, at: now, index: 0 }] })
  assert.equal((await margin(path)).threads[0]!.sent!.messages, 3)
})

test('what an agent has left without an answer can be sent once more', async () => {
  const { agent, change, margin, mine } = await startComments()
  const path = await mine('plan.md', 'text')
  const thread = async (id: string | undefined): Promise<Thread> => (await margin(path)).threads.find(thread => thread.id === id)!
  const send = async (id: string | undefined, session: string): Promise<unknown> => {
    const { messages } = await thread(id)
    return change(path, { kind: 'sent', session, threads: [{ id, at: messages.at(-1)!.at, index: messages.length - 1 }] })
  }
  const { id: first } = await change(path, { kind: 'add', text: 'two hours' })
  const { id: asked } = await change(path, { kind: 'add', text: 'who watches it' })
  await send(first, 's')
  await send(asked, 's')
  await agent.comment('reply', path, { id: asked, outcome: 'question', text: 'you or me?' })
  // What has an answer stays as it is, and so does what nobody knows.
  const again = async (): Promise<boolean[]> => (await change(path, { kind: 'again', ids: [first, asked, 'gone'] })).threads.map(isUnsent)
  assert.deepEqual(await again(), [true, false])
  // The conversation may still answer what it has got, so that stays.
  await assert.rejects(change(path, { kind: 'edit', id: first, text: 'a day' }), code('ALREADY_SENT'))
  await send(first, 't')
  assert.deepEqual([(await thread(first)).sent, isUnsent(await thread(first))], [{ session: 't', messages: 1 }, false])

  await change(path, { kind: 'resolve', id: first, resolved: true })
  assert.deepEqual(await again(), [false, false])
  await assert.rejects(change(path, { kind: 'again' }), code('BAD_REQUEST'))
})

test('an answer whose change the user has taken back says so, until they undo that', async () => {
  const { agent, change, margin, mine } = await startComments()
  const path = await mine('plan.md', 'text')
  const { id } = await change(path, { kind: 'add', text: 'two hours' })
  const { id: other } = await change(path, { kind: 'add', text: 'who watches it' })
  await agent.comment('reply', path, { id, outcome: 'changed', text: 'done' })
  await agent.comment('reply', path, { id: other, outcome: 'declined', text: 'no' })
  const said = async (id: string | undefined): Promise<readonly Message[]> => (await margin(path)).threads.find(thread => thread.id === id)!.messages
  const [first, second] = [(await said(id)).at(-1)!, (await said(other)).at(-1)!]
  const answers = [{ id, at: first.at }, { id: other, at: second.at }, { id: 'gone', at: first.at }]
  await change(path, { kind: 'revert', answers, reverted: true })
  // Read again from the file.
  assert.deepEqual([(await said(id)).at(-1), (await said(other)).at(-1)], [{ ...first, reverted: true }, second])

  // The next answer is one of its own.
  await change(path, { kind: 'reply', id, text: 'a day then' })
  await agent.comment('reply', path, { id, outcome: 'changed', text: 'a day it is' })
  assert.deepEqual((await said(id)).map(({ reverted }) => reverted), [undefined, true, undefined, undefined])

  await change(path, { kind: 'revert', answers, reverted: false })
  assert.deepEqual((await said(id))[1], first)
  await assert.rejects(change(path, { kind: 'revert', reverted: true }), code('BAD_REQUEST'))
})

test('an agent that answers after all has answered what was to be sent again', async () => {
  const { agent, change, margin, mine } = await startComments()
  const path = await mine('plan.md', 'text')
  const { id } = await change(path, { kind: 'add', text: 'two hours' })
  const said = async (): Promise<string[]> => (await margin(path)).threads[0]!.messages.map(({ text }) => text)
  const send = async (): Promise<unknown> => {
    const { messages } = (await margin(path)).threads[0]!
    return change(path, { kind: 'sent', session: 's', threads: [{ id, at: messages.at(-1)!.at, index: messages.length - 1 }] })
  }
  await send()
  await agent.comment('reply', path, { id, outcome: 'question', text: 'or a day?' })
  await change(path, { kind: 'reply', id, text: 'a day' })
  await send()
  await change(path, { kind: 'again', ids: [id] })
  // It goes on with what it has got, without a look at the comments.
  await agent.comment('reply', path, { id, outcome: 'changed', text: 'done' })
  assert.deepEqual(await said(), ['two hours', 'or a day?', 'a day', 'done'])
  assert.equal(isUnsent((await margin(path)).threads[0]!), false)

  // What the user has added meanwhile comes behind its answer, and is still to be sent.
  await change(path, { kind: 'reply', id, text: 'or two' })
  await send()
  await change(path, { kind: 'again', ids: [id] })
  await change(path, { kind: 'reply', id, text: 'at least' })
  await agent.comment('reply', path, { id, outcome: 'declined', text: 'no' })
  assert.deepEqual((await said()).slice(4), ['or two', 'no', 'at least'])
  assert.equal(isUnsent((await margin(path)).threads[0]!), true)
})

test('an answer that is quicker than the word that something was sent comes behind it', async () => {
  const { agent, change, margin, mine } = await startComments()
  const path = await mine('plan.md', 'text')
  const { id } = await change(path, { kind: 'add', text: 'two hours' })
  await agent.comment('reply', path, { id, outcome: 'question', text: 'or a day?' })
  await change(path, { kind: 'reply', id, text: 'a day' })
  const { threads: [thread] } = await change(path, { kind: 'reply', id, text: 'at least' })
  const texts = async (): Promise<string[]> => (await margin(path)).threads[0]!.messages.map(({ text }) => text)
  const sent = { kind: 'sent' as const, session: 's', threads: [{ id, at: thread!.messages[3]!.at, index: 3 }] }
  assert.deepEqual(await texts(), ['two hours', 'or a day?', 'a day', 'at least'])
  await agent.comment('reply', path, { id, outcome: 'changed', text: 'done' })
  await change(path, { kind: 'reply', id, text: 'thanks' })
  await change(path, sent)
  assert.deepEqual(await texts(), ['two hours', 'or a day?', 'a day', 'at least', 'done', 'thanks'])
  assert.equal(isUnsent((await margin(path)).threads[0]!), true)
  // Saying it again changes nothing.
  await change(path, sent)
  assert.deepEqual(await texts(), ['two hours', 'or a day?', 'a day', 'at least', 'done', 'thanks'])
  assert.deepEqual((await margin(path)).threads[0]!.sent, { session: 's', messages: 5 })
})

test('an undo brings back that agents wrote it, along with what they wrote', async () => {
  const { agent, change, margin, mine, open, send, type } = await startComments()
  const [was, now] = ['Watch it for a week.\n\nThen go.\n', 'Watch it for three days.\n\nThen go slowly.\n']
  const path = await mine('plan.md', was)
  const before = async (): Promise<string | undefined> => (await margin(path)).before
  await change(path, { kind: 'add', text: 'sooner, and slowly' })
  await send(path)
  await agent.read(path)
  await agent.call('note_write', { path, content: now })
  // One of them, and then the other.
  const half = now.replace('three days', 'a week')
  await type(path, half)
  assert.equal(await before(), was)
  await type(path, was)
  assert.equal(await before(), undefined)
  await type(path, half)
  assert.equal(await before(), was)
  await type(path, now)
  assert.equal(await before(), was)
  // And again, with something of the user's own in between.
  await type(path, was)
  await type(path, `${was}\nDone.\n`)
  assert.equal(await before(), undefined)
  await type(path, was)
  await type(path, now)
  assert.equal(await before(), was)
  // What the user writes over it comes back in the same way.
  await type(path, 'All mine.\n')
  assert.equal(await before(), undefined)
  await type(path, now)
  assert.equal(await before(), was)
  // Once they have seen it, it is theirs.
  await change(path, { kind: 'accept', version: (await open(path)).version })
  await type(path, was)
  await type(path, now)
  assert.equal(await before(), undefined)
})

test('closing a comment is seeing what was changed for it, and leaves the rest to be seen', async () => {
  const { agent, change, margin, mine, open, row, send, type } = await startComments()
  const [was, now] = ['# Plan\n\nWatch it for a week.\n\nThen go.\n', '# Plan\n\nWatch it for three days.\n\nThen go slowly.\n']
  const path = await mine('plan.md', was)
  const { id: week } = await change(path, { kind: 'add', text: 'sooner' })
  const { id: slowly } = await change(path, { kind: 'add', text: 'slowly' })
  const done = await send(path)
  await agent.read(path)
  await agent.call('note_write', { path, content: now })
  done()
  const state = async (): Promise<unknown[]> => {
    const { before, threads } = await margin(path)
    return [before, ...threads.map(({ resolved }) => resolved === true)]
  }
  // What the page says is about the note it shows.
  const half = was.replace('a week', 'three days')
  await assert.rejects(change(path, { kind: 'accept', version: 'older', resolve: week, before: half }), code('NOT_LATEST'))
  assert.deepEqual(await state(), [was, false, false])
  await change(path, { kind: 'accept', version: (await open(path)).version, resolve: week, before: half })
  assert.deepEqual(await state(), [half, true, false])
  assert.equal((await row(path))?.changed, true)
  // Taking back the rest and undoing that does not bring back what they have seen.
  await type(path, half)
  assert.deepEqual(await state(), [undefined, true, false])
  await type(path, now)
  assert.deepEqual(await state(), [half, true, false])
  await change(path, { kind: 'accept', version: (await open(path)).version, resolve: slowly })
  assert.deepEqual(await state(), [undefined, true, true])
  assert.equal((await row(path))?.changed, undefined)
})

test('the lines of a note end as they did when only some of its changes have been seen', async () => {
  const { agent, change, margin, mine, open, send } = await startComments()
  const path = await mine('plan.md', '\ufeffWatch it for a week.\r\n\r\nThen go.\r\n')
  const { id } = await change(path, { kind: 'add', text: 'sooner' })
  await send(path)
  await agent.read(path)
  await agent.edit(path, 'a week', 'three days')
  await agent.edit(path, 'Then go.', 'Then go slowly.')
  await change(path, { kind: 'accept', version: (await open(path)).version, resolve: id, before: '\ufeffWatch it for three days.\r\n\r\nThen go.\r\n' })
  assert.equal((await margin(path)).before, 'Watch it for three days.\n\nThen go.\n')
  await change(path, { kind: 'accept', version: (await open(path)).version, resolve: id, before: '\ufeffWatch it for three days.\r\n\r\nThen go slowly.\r\n' })
  assert.equal((await margin(path)).before, undefined)
})

test('closing a comment that nothing was changed for leaves all there is to be seen', async () => {
  const { agent, change, margin, mine, send } = await startComments()
  const path = await mine('plan.md', 'Watch it for a week.\n')
  await change(path, { kind: 'add', text: 'sooner' })
  const { id } = await change(path, { kind: 'add', text: 'and in French' })
  await send(path)
  await agent.read(path)
  await agent.edit(path, 'a week', 'three days')
  await agent.comment('reply', path, { id, outcome: 'declined', text: 'nobody reads that here' })
  await change(path, { kind: 'resolve', id, resolved: true })
  assert.equal((await margin(path)).before, 'Watch it for a week.\n')
})

test('what an earlier version has kept is about comments only if there are any', async () => {
  const { change, margin, mine, open, row } = await startComments()
  const kept = { before: 'Watch it for a week.\n', after: 'Watch it for three days.\n', session: 's' }
  const old = async (name: string, threads: readonly object[]): Promise<{ path: string; file: string }> => {
    const path = await mine(name, kept.after)
    const file = JSON.stringify({ threads, ...kept })
    await writeFile(marginFile(path), file)
    return { path, file }
  }
  const { path, file } = await old('asked.md', [])
  assert.deepEqual(plain(await margin(path)), { threads: [], session: 's' })
  assert.equal((await row(path))?.changed, undefined)
  // Looking at a note writes nothing.
  assert.equal(await readFile(marginFile(path), 'utf8'), file)
  await change(path, { kind: 'add', text: 'why?' })
  assert.equal((await margin(path)).before, undefined)

  const { path: other } = await old('commented.md', [{ id: 'k3f1', messages: [{ by: 'user', at: 1, text: 'sooner' }] }])
  assert.deepEqual([(await margin(other)).before, (await row(other))?.changed], [kept.before, true])
  await change(other, { kind: 'reply', id: 'k3f1', text: 'or later' })
  assert.equal((await margin(other)).before, kept.before)
  await change(other, { kind: 'accept', version: (await open(other)).version })
  assert.deepEqual([(await margin(other)).before, (await row(other))?.changed], [undefined, undefined])
})
