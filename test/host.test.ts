/** The model tools and the guards. */
import assert from 'node:assert/strict'
import { mkdir, readFile, readdir, rename, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { UserQuestionError } from '@deepseek-ai/dsh-user-questions'
import { CONFIRM_LABEL, REVISE_LABEL } from '../src/shared.ts'
import { code, setup } from './host.ts'

test('an agent creates a note and may replace the version it wrote', async () => {
  const { session, file } = await setup()
  const agent = session('a')
  assert.equal((await agent.write('plan', 'one')).operation, 'create')
  assert.equal((await agent.write('plan', 'two')).operation, 'update')
  assert.equal(await readFile(file('plan'), 'utf8'), 'two')
})

test('an agent cannot replace text the user changed until it has read it', async () => {
  const { session, file, target } = await setup()
  const agent = session('a')
  await agent.write('plan', 'draft')
  await writeFile(file('plan'), 'draft, edited by the user')
  await assert.rejects(agent.write('plan', 'overwrite'), code('FS_STALE_VERSION'))
  assert.equal(await readFile(file('plan'), 'utf8'), 'draft, edited by the user')
  await agent.read(await target('.dsh/notes/plan.md'))
  await agent.write('plan', 'merged')
  assert.equal(await readFile(file('plan'), 'utf8'), 'merged')
})

test('an agent cannot replace a note only another session has seen', async () => {
  const { session, file } = await setup()
  await session('a').write('plan', 'from a')
  await assert.rejects(session('b').write('plan', 'from b'), code('FS_NOT_OBSERVED'))
  assert.equal(await readFile(file('plan'), 'utf8'), 'from a')
})

test('the built-in file tools are guarded on notes, and untouched on other files', async () => {
  const { root, session, file, target } = await setup()
  const agent = session('a')
  await agent.write('plan', 'draft')
  const note = await target('.dsh/notes/plan.md')
  const seen = await agent.editIntent(note)
  await writeFile(file('plan'), 'draft, edited by the user')
  // Still the version the agent saw, so the filesystem refuses the edit.
  assert.deepEqual(await agent.editIntent(note), seen)
  await assert.rejects(session('b').editIntent(note), code('FS_NOT_OBSERVED'))
  assert.equal((await agent.writeIntent(note))?.kind, 'replaceIfVersion')

  await writeFile(join(root, 'README.md'), 'readme')
  const other = await target('README.md')
  assert.equal(await agent.editIntent(other), undefined)
  assert.equal(await agent.writeIntent(other), undefined)
})

test('a confirmed review returns what the user left, and the agent may continue from it', async () => {
  const { session, user, file } = await setup()
  const agent = session('a')
  await agent.write('plan', 'draft')
  user.reply = async () => {
    await writeFile(file('plan'), 'edited during the review')
    return { selected: [CONFIRM_LABEL] }
  }
  const review = await agent.review('plan')
  assert.deepEqual([review.decision, review.changed, review.content], ['confirmed', true, 'edited during the review'])
  await agent.write('plan', 'next')
})

test('a review reports edits made before it started', async () => {
  const { session, file } = await setup()
  const agent = session('a')
  await agent.write('plan', 'draft')
  await writeFile(file('plan'), 'edited before the review')
  const review = await agent.review('plan')
  assert.deepEqual([review.changed, review.content], [true, 'edited before the review'])
  assert.equal((await agent.review('plan')).changed, false)
})

test('only Confirm is approval', async () => {
  const { session, user } = await setup()
  const agent = session('a')
  await agent.write('plan', 'draft')
  user.reply = async () => ({ selected: [REVISE_LABEL], custom: ' smaller steps ' })
  assert.deepEqual(await agent.review('plan').then(({ decision, feedback }) => [decision, feedback]), ['changes_requested', 'smaller steps'])
  // The generic question card lets the user type an answer without choosing an option.
  user.reply = async () => ({ selected: [], custom: 'confirm' })
  assert.equal((await agent.review('plan')).decision, 'changes_requested')
  assert.equal(agent.state.concluded, false)
  user.reply = () => Promise.reject(new UserQuestionError('cancelled', 'ASK_CANCELLED'))
  assert.equal((await agent.review('plan')).decision, 'dismissed')
  assert.equal(agent.state.concluded, true)
  user.reply = () => Promise.reject(new UserQuestionError('nobody can answer', 'ASK_UNAVAILABLE'))
  await assert.rejects(agent.review('plan'), code('ASK_UNAVAILABLE'))
})

test('a review needs an existing note, and names cannot leave the notes directory', async () => {
  const { session } = await setup()
  const agent = session('a')
  await assert.rejects(agent.review('missing'), code('FS_NOT_FOUND'))
  await assert.rejects(agent.write('../escape', 'x'), /name must start with/)
})

test('an agent deletes a note it has read, and only to the trash', async () => {
  const { root, session, file, target } = await setup()
  const agent = session('a')
  await agent.write('plan', 'done')
  await assert.rejects(session('b').delete('plan'), code('FS_NOT_OBSERVED'))
  await writeFile(file('plan'), 'done, and the user added something')
  await assert.rejects(agent.delete('plan'), code('FS_STALE_VERSION'))
  await agent.read(await target('.dsh/notes/plan.md'))
  await agent.delete('plan')
  await assert.rejects(stat(file('plan')), code('ENOENT'))
  await assert.rejects(agent.delete('plan'), code('FS_NOT_FOUND'))
  await agent.write('plan', 'another plan')
  await agent.delete('plan')
  const trash = join(root, '.dsh/notes/.trash')
  assert.deepEqual((await readdir(trash)).sort(), ['plan-2.md', 'plan.md'])
  assert.equal(await readFile(join(trash, 'plan.md'), 'utf8'), 'done, and the user added something')
})

test('notes behind a link are guarded like any other', async () => {
  const { root, session, file, target } = await setup()
  await mkdir(join(root, '.dsh'))
  await mkdir(join(root, 'docs'))
  await symlink(join(root, 'docs'), dirname(file('plan')))
  const agent = session('a')
  await agent.write('plan', 'draft')
  await writeFile(file('plan'), 'draft, edited by the user')
  await assert.rejects(agent.write('plan', 'overwrite'), code('FS_STALE_VERSION'))
  // The path the agent was given leads around the link.
  await assert.rejects(session('b').editIntent(await target('docs/plan.md')), code('FS_NOT_OBSERVED'))
  assert.equal(await readFile(file('plan'), 'utf8'), 'draft, edited by the user')
})

test('an answer counts even when the note is gone by then', async () => {
  const { base, session, user, file } = await setup()
  const agent = session('a')
  await agent.write('plan', 'draft')
  user.reply = async () => {
    await rename(file('plan'), join(base, 'kept-by-the-user.md'))
    return { selected: [REVISE_LABEL], custom: 'smaller steps' }
  }
  const review = await agent.review('plan')
  assert.deepEqual([review.decision, review.feedback, review.changed, review.content], ['changes_requested', 'smaller steps', true, undefined])

  await agent.write('plan', 'draft')
  user.reply = async () => {
    await rm(file('plan'))
    throw new UserQuestionError('cancelled', 'ASK_CANCELLED')
  }
  assert.equal((await agent.review('plan')).decision, 'dismissed')
  assert.equal(agent.state.concluded, true)
})
