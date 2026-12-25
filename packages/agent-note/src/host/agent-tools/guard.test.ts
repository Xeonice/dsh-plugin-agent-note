/** dsh's own file tools, kept off notes they must not change. */
import assert from 'node:assert/strict'
import { mkdir, symlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { refused, startAgent } from '../../../test-setup/agents.ts'
import { startComments } from '../../../test-setup/comments.ts'
import { code, setup } from '../../../test-setup/host.ts'

async function setupLinked() {
  const host = await setup()
  await mkdir(join(host.root, 'docs'))
  await mkdir(join(host.root, '.dsh'))
  await symlink(join(host.root, 'docs'), join(host.root, '.dsh/notes'))
  await writeFile(join(host.root, 'docs/plan.md'), 'draft')
  return { ...host, agent: host.session('a') }
}

test('the built-in file tools are guarded on notes, and untouched on other files', async () => {
  const { root, agent, session, file, target } = await startAgent()
  await agent.write('plan', 'draft')
  const note = await target('.dsh/notes/plan.md')
  const seen = await agent.editIntent(note)
  await writeFile(file('plan'), 'draft, edited by the user')
  // Still the version the agent saw, so the filesystem refuses the edit.
  assert.deepEqual(await agent.editIntent(note), seen)
  await assert.rejects(session('b').editIntent(note), code('FS_NOT_OBSERVED'))
  assert.equal((await agent.writeIntent(note))?.kind, 'replaceIfVersion')
  // Deleting a file for good is what these tools do.
  await agent.read(note)
  await assert.rejects(agent.deleteIntent(note), refused('FS_PERMISSION_DENIED', /trash with note_manage/))

  await writeFile(join(root, 'README.md'), 'readme')
  const other = await target('README.md')
  await agent.read(other)
  for (const intent of [agent.editIntent, agent.writeIntent, agent.deleteIntent]) assert.equal(await intent(other), undefined)
})

test('the built-in file tools cannot change the user\'s notes, nor either trash', async () => {
  const { agent, mine, library, target } = await startAgent()
  const intents = [agent.writeIntent, agent.editIntent, agent.deleteIntent]
  const theirs = await mine('a.md', 'mine')
  await agent.read(theirs)
  for (const path of [theirs, join(library, 'new.md'), join(library, '.assets/a.png')]) {
    for (const intent of intents) await assert.rejects(intent(await target(path)), refused('FS_PERMISSION_DENIED', /note_edit, note_write or note_manage/))
  }
  const own = (await agent.write('plan', 'draft')).path
  for (const path of [own, theirs]) {
    const trashed = (await agent.manage('trash', { path })).path!
    await agent.read(trashed)
    for (const intent of intents) await assert.rejects(intent(await target(trashed)), refused('FS_PERMISSION_DENIED', /Restore it with note_manage/))
    await assert.rejects(agent.edit(trashed, 'm', 'n'), refused('IN_TRASH', /Restore it/))
  }
  for (const intent of intents) await assert.rejects(intent(await target('.dsh/notes/.trash/new.md')), code('FS_PERMISSION_DENIED'))
})

test('notes behind a link are guarded like any other', async () => {
  const { root, agent, session, file, target, text } = await startAgent()
  await mkdir(join(root, '.dsh'))
  await mkdir(join(root, 'docs'))
  await symlink(join(root, 'docs'), dirname(file('plan')))
  const { path } = await agent.write('plan', 'draft')
  assert.equal(path, join(root, 'docs/plan.md'))
  await writeFile(file('plan'), 'draft, edited by the user')
  await assert.rejects(agent.write('plan', 'overwrite'), code('FS_STALE_VERSION'))
  // The path the agent was given leads around the link.
  await assert.rejects(session('b').editIntent(await target('docs/plan.md')), code('FS_NOT_OBSERVED'))
  assert.equal(await text(file('plan')), 'draft, edited by the user')
  await agent.read(path)
  const trashed = (await agent.manage('trash', { path })).path!
  assert.equal(trashed, join(root, 'docs/.trash/plan.md'))
  await assert.rejects(agent.editIntent(await target(trashed)), code('FS_PERMISSION_DENIED'))
})

test('a note is not deleted over the comments of the user, nor moved by a patch', async () => {
  const { url, agent, target } = await startAgent()
  const { path } = await agent.write('plan', '# Plan')
  const response = await fetch(`${url}/margin?${new URLSearchParams({ path })}`, { method: 'POST', body: JSON.stringify({ kind: 'add', text: 'why?' }) })
  const { id } = await response.json() as { id: string }
  await assert.rejects(agent.manage('trash', { path }), refused('UNANSWERED', /note_comment/))
  const file = await target('.dsh/notes/plan.md')
  for (const from of ['.dsh/notes/plan.md', './.dsh/notes/plan.md', '../.dsh/notes/plan.md', path]) {
    await assert.rejects(agent.patchIntent(file, `*** Begin Patch\n*** Update File: ${from}\n*** Move to: docs/plan.md\n*** End Patch`), /note_manage/, from)
  }
  // The same patch may move other files.
  await agent.patchIntent(file, '*** Begin Patch\n*** Update File: docs/plan.md\n*** Move to: docs/old.md\n*** Update File: .dsh/notes/plan.md\n@@\n-# Plan\n+# The plan\n*** End Patch')
  await agent.comment('reply', path, { id, outcome: 'declined', text: 'because' })
  await agent.manage('trash', { path })
})

test('notes behind a link are guarded before anyone has looked at notes', async () => {
  const { root, agent, target, workspaces } = await setupLinked()
  workspaces.push({ path: root, title: 'workspace' })
  await assert.rejects(agent.deleteIntent(await target('docs/plan.md')), code('FS_PERMISSION_DENIED'))
  await assert.rejects(agent.writeIntent(await target('docs/.plan.md.json')), code('FS_PERMISSION_DENIED'))
})

test('notes behind a link are guarded in a workspace that came later', async () => {
  const { root, agent, target, workspaces } = await setupLinked()
  await agent.writeIntent(await target('other.txt'))
  workspaces.push({ path: root, title: 'workspace' })
  await assert.rejects(agent.deleteIntent(await target('.dsh/notes/plan.md')), code('FS_PERMISSION_DENIED'))
  await assert.rejects(agent.deleteIntent(await target('docs/plan.md')), code('FS_PERMISSION_DENIED'))
})

test('the built-in file tools stay out of the margins', async () => {
  const { agent, change, target } = await startComments()
  const { path } = await agent.write('plan', 'text')
  await change(path, { kind: 'add', text: 'why?' })
  const beside = await target('.dsh/notes/.plan.md.json')
  for (const intent of [agent.editIntent, agent.writeIntent, agent.deleteIntent]) await assert.rejects(intent(beside), /note_comment/)
})
