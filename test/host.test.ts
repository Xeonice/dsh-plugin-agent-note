/** The model tools and the guard. */
import assert from 'node:assert/strict'
import { mkdir, readFile, readdir, realpath, rename, rm, stat, symlink, truncate, utimes, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { noteDeeds, type NoteDeed } from '../src/client/turn-notes.ts'
import { MAX_IMAGE_BYTES, MAX_NOTE_BYTES, type OnRecord } from '../src/shared.ts'
import { code, setup } from './host.ts'

const PNG = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.from('one')])

/** A Host with an agent, and the user's library. */
async function start() {
  const host = await setup()
  const agent = host.session('a')
  const library = join(host.base, 'home/data/dsh-plugin-agent-note/notes')
  return {
    ...host, agent, library,
    /** Put a note into the user's library, as another program would. */
    mine: async (path: string, text: string): Promise<string> => {
      await mkdir(dirname(join(library, path)), { recursive: true })
      await writeFile(join(library, path), text)
      return join(library, path)
    },
    text: (path: string) => readFile(path, 'utf8'),
  }
}

/** An error an agent can act on: its code, and what the message has to say. */
const refused = (expected: string, says: RegExp) => (error: unknown) => {
  assert.equal((error as { code?: string }).code, expected, String(error))
  assert.match((error as Error).message, says)
  return true
}

test('an agent creates a note and may replace the version it wrote', async () => {
  const { agent, file, text, toolNames } = await start()
  assert.deepEqual(toolNames(), ['note_list', 'note_write', 'note_edit', 'note_manage', 'note_comment'])
  assert.deepEqual(await agent.write('plan', 'one'), { path: file('plan'), title: 'one', operation: 'create' })
  assert.equal((await agent.write('plan', 'two')).operation, 'update')
  assert.equal(await text(file('plan')), 'two')
})

test('an agent starts, replaces and edits notes of the user', async () => {
  const { agent, session, library, mine, text } = await start()
  await mkdir(join(library, 'Work'))
  const top = await agent.call<{ path: string; operation: string }>('note_write', { folder: '', content: '# Top' })
  const { path } = await agent.call<{ path: string }>('note_write', { folder: 'Work', content: '# In a folder' })
  assert.deepEqual([dirname(top.path), top.operation, dirname(path)], [library, 'create', join(library, 'Work')])
  assert.match(top.path, /\/\d{8}-\d{9}\.md$/)
  await assert.rejects(agent.call('note_write', { folder: 'Missing', content: 'x' }), refused('NO_FOLDER', /note_list/))
  await assert.rejects(agent.call('note_write', { folder: '../..', content: 'x' }), code('NO_FOLDER'))
  assert.deepEqual((await readdir(library)).sort(), [top.path.slice(library.length + 1), 'Work'].sort())

  const theirs = await mine('list.md', '- eggs\n- milk\n- eggs\n')
  await assert.rejects(agent.edit(theirs, 'milk', 'tea'), refused('FS_NOT_OBSERVED', /not read it.*Nothing was done/))
  await assert.rejects(session('b').call('note_write', { path: theirs, content: 'x' }), code('FS_NOT_OBSERVED'))
  assert.equal(await text(theirs), '- eggs\n- milk\n- eggs\n')
  await agent.read(theirs)
  assert.deepEqual(await agent.edit(theirs, 'milk', 'tea'), { path: theirs, title: 'eggs', count: 1 })
  await assert.rejects(agent.edit(theirs, 'eggs', 'jam'), code('FS_AMBIGUOUS_EDIT'))
  await assert.rejects(agent.edit(theirs, 'bread', 'jam'), code('FS_EDIT_NOT_FOUND'))
  await agent.edit(theirs, 'eggs', 'jam', true)
  assert.equal(await text(theirs), '- jam\n- tea\n- jam\n')
  assert.deepEqual(await agent.call('note_write', { path: theirs, content: 'new' }), { path: theirs, title: 'new', operation: 'update' })
  assert.equal(await text(theirs), 'new')
})

test('an agent cannot replace text the user changed until it has read it, on either shelf', async () => {
  const { agent, file, mine, text } = await start()
  const own = (await agent.write('plan', 'draft')).path
  const theirs = await mine('a.md', 'draft')
  await agent.read(theirs)
  for (const path of [own, theirs]) {
    await writeFile(path, 'draft, edited by the user')
    const replace = (): Promise<unknown> => path === own ? agent.write('plan', 'merged') : agent.call('note_write', { path, content: 'merged' })
    for (const attempt of [replace, () => agent.edit(path, 'draft', 'x'), () => agent.manage('trash', { path })]) {
      const now = `${await text(path)}, again`
      await writeFile(path, now)
      await assert.rejects(attempt(), refused('FS_STALE_VERSION', new RegExp(`changed since.*Nothing was done.*\\n\\n${now}$`, 's')))
      assert.equal(await text(path), now)
    }
    // It has been told what the note says.
    await replace()
    assert.equal(await text(path), 'merged')
  }
  assert.equal(own, file('plan'))
})

test('an agent whose own file tools dsh does not hear of can still change notes', async () => {
  const { agent, session, mine, text } = await start()
  const path = await mine('a.md', '# Plan\n\nWatch it for 30 minutes.\n')
  const edit = (): Promise<unknown> => agent.edit(path, '30 minutes', 'a day')
  await assert.rejects(edit(), refused('FS_NOT_OBSERVED', /\n\n# Plan\n\nWatch it for 30 minutes\.\n$/))
  // Only the one that was told has seen it.
  await assert.rejects(session('b').manage('trash', { path }), code('FS_NOT_OBSERVED'))
  await edit()
  assert.equal(await text(path), '# Plan\n\nWatch it for a day.\n')

  // Too much to go with a refusal, so nothing counts as seen.
  const long = await mine('long.md', 'x'.repeat(60_000))
  for (let time = 0; time < 2; time++) await assert.rejects(agent.call('note_write', { path: long, content: 'y' }), refused('FS_NOT_OBSERVED', /too long to be shown here.*leave the change to the user\.$/))
  await agent.read(long)
  await writeFile(long, 'z'.repeat(60_000))
  await assert.rejects(agent.manage('trash', { path: long }), refused('FS_STALE_VERSION', /too long to be shown here.*leave the change to the user\.$/))
})

test('what a program is told, its model has not seen', async () => {
  const { agent, file, session, text } = await start()
  const { path } = await session('b').write('plan', 'what the user wants kept')
  const attempts: (() => Promise<unknown>)[] = [() => agent.write('plan', 'x'), () => agent.edit(path, 'kept', 'gone'), () => agent.manage('trash', { path })]
  for (const attempt of attempts) {
    agent.nextStep()
    // Without the text, as the next call would be refused all the same.
    await assert.rejects(agent.inProgram(attempt), refused('FS_NOT_OBSERVED', /Read it first; for a new note, pick another name\.$/))
  }
  agent.nextStep()
  await assert.rejects(agent.write('plan', 'x'), refused('FS_NOT_OBSERVED', /wants kept$/))
  agent.nextStep()
  // Now it has, whoever makes the call.
  await agent.inProgram(() => agent.write('plan', 'done'))
  assert.equal(await text(file('plan')), 'done')
})

test('what a refusal tells an agent counts from the next step of its model', async () => {
  const { agent, mine, text } = await start()
  const path = await mine('a.md', 'keep, and more')
  agent.nextStep()
  // The model made these calls together, and a program can go on after an error, without anybody having read it.
  await assert.rejects(agent.edit(path, 'keep', 'k'), refused('FS_NOT_OBSERVED', /keep, and more$/))
  // The text goes with one of them only.
  await assert.rejects(agent.call('note_write', { path, content: 'all new' }), refused('FS_NOT_OBSERVED', /The refusal of an earlier call shows all it says now/))
  await assert.rejects(agent.manage('trash', { path }), code('FS_NOT_OBSERVED'))
  assert.equal(await text(path), 'keep, and more')
  await writeFile(path, 'keep, and much more')
  await assert.rejects(agent.edit(path, 'keep', 'k'), refused('FS_NOT_OBSERVED', /keep, and much more$/))
  agent.nextStep()
  await agent.edit(path, 'keep', 'k')
  assert.equal(await text(path), 'k, and much more')

  // The user has changed it between the steps, so that it is not what the agent was told.
  await writeFile(path, 'one')
  await assert.rejects(agent.edit(path, 'k', 'x'), code('FS_STALE_VERSION'))
  await writeFile(path, 'two')
  agent.nextStep()
  await assert.rejects(agent.call('note_write', { path, content: 'x' }), refused('FS_STALE_VERSION', /two$/))
  // What it has read since counts for more than what it was told.
  await writeFile(path, 'three')
  await agent.read(path)
  agent.nextStep()
  await agent.call('note_write', { path, content: 'four' })
  assert.equal(await text(path), 'four')
})

test('an agent is told that a note is gone, and can write it again', async () => {
  const { agent, file, text } = await start()
  const { path } = await agent.write('plan', 'one')
  await rm(path)
  await assert.rejects(agent.write('plan', 'two'), refused('FS_STALE_VERSION', /is not there any more/))
  assert.equal((await agent.write('plan', 'two')).operation, 'create')
  assert.equal(await text(file('plan')), 'two')

  // It knows that itself after it has moved the note away, or looked for it, whatever a refusal said before.
  for (const goes of [() => agent.manage('move', { path, folder: '' }), async () => { await rm(path); await agent.read(path) }]) {
    await writeFile(path, 'by the user')
    agent.nextStep()
    await assert.rejects(agent.write('plan', 'three'), refused('FS_STALE_VERSION', /by the user$/))
    await goes()
    agent.nextStep()
    assert.equal((await agent.write('plan', 'three')).operation, 'create')
  }
})

test('a folder is kept over a note that has changed, and the agent is told which', async () => {
  const { agent, mine } = await start()
  await mine('Work/a.md', 'seen by nobody')
  for (const now of ['short', 'z'.repeat(60_000), Buffer.from([0xff, 0xfe, 0x00])]) {
    const path = await mine('Work/plan.md', 'text')
    await agent.read(path)
    await writeFile(path, now)
    const remove = (): Promise<unknown> => agent.manage('delete_folder', { folder: 'Work' })
    for (const attempt of [() => agent.inProgram(remove), remove]) {
      await assert.rejects(attempt(), refused('FS_STALE_VERSION', /^note ".*\/Work\/plan\.md" changed since you last read it/))
    }
    assert.deepEqual(await readFile(path), Buffer.from(now))
  }
})

test('a refusal does not show what a link in the place of a note leads to', async () => {
  const { base, agent, file } = await start()
  await agent.write('plan', 'draft')
  await writeFile(join(base, 'secret.md'), 'secret')
  await symlink(join(base, 'secret.md'), file('other'))
  for (let time = 0; time < 2; time++) await assert.rejects(agent.write('other', 'x'), (error: Error) => !error.message.includes('secret'))
  assert.equal(await readFile(join(base, 'secret.md'), 'utf8'), 'secret')
})

test('an agent cannot replace a note only another session has seen', async () => {
  const { agent, session, file, text } = await start()
  await agent.write('plan', 'from a')
  await assert.rejects(session('b').write('plan', 'from b'), code('FS_NOT_OBSERVED'))
  await assert.rejects(session('b').manage('trash', { path: file('plan') }), code('FS_NOT_OBSERVED'))
  assert.equal(await text(file('plan')), 'from a')
})

test('a read-only session can list notes and change none', async () => {
  const { agent, policy, mine, library, file, text } = await start()
  const own = (await agent.write('plan', 'draft')).path
  const theirs = await mine('Work/a.md', 'text')
  await agent.read(theirs)
  policy.mode = 'read-only'
  const attempts: (() => Promise<unknown>)[] = [
    () => agent.write('plan', 'x'),
    () => agent.write('other', 'x'),
    () => agent.call('note_write', { folder: '', content: 'x' }),
    () => agent.call('note_write', { path: theirs, content: 'x' }),
    () => agent.edit(theirs, 'text', 'x'),
    () => agent.manage('pin', { path: own }),
    () => agent.manage('trash', { path: own }),
    () => agent.manage('move', { path: own, folder: '' }),
    () => agent.manage('create_folder', { name: 'New' }),
    () => agent.manage('delete_folder', { folder: 'Work' }),
  ]
  for (const attempt of attempts) await assert.rejects(attempt(), code('FS_SANDBOX_DENIED'), String(attempt))
  assert.deepEqual([await text(file('plan')), await text(theirs), await readdir(library)], ['draft', 'text', ['Work']])
  assert.deepEqual((await agent.list()).notes.map(note => [note.title, note.pinned]).sort(), [['draft', false], ['text', false]])
})

test('the built-in file tools are guarded on notes, and untouched on other files', async () => {
  const { root, agent, session, file, target } = await start()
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
  const { agent, mine, library, target } = await start()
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

test('an agent deletes notes only to the trash, and brings them back', async () => {
  const { agent, file, root, text } = await start()
  const { path } = await agent.write('plan', 'done')
  const trashed = (await agent.manage('trash', { path })).path!
  await assert.rejects(stat(file('plan')), code('ENOENT'))
  await assert.rejects(agent.manage('trash', { path }), code('FS_NOT_FOUND'))
  // The name is free again, for another note.
  assert.equal((await agent.write('plan', 'another plan')).operation, 'create')
  await agent.manage('trash', { path })
  const trash = join(root, '.dsh/notes/.trash')
  assert.deepEqual((await readdir(trash)).sort(), ['plan-2.md', 'plan.md'])
  assert.equal(await text(join(trash, 'plan.md')), 'done')

  await assert.rejects(agent.manage('restore', { path: file('missing') }), code('FS_NOT_FOUND'))
  assert.deepEqual(await agent.manage('restore', { path: trashed }), { path, title: 'done' })
  assert.equal(await text(path), 'done')
  await assert.rejects(agent.manage('restore', { path }), refused('NOT_IN_TRASH', /note_list/))
  // Whoever restored it, the agent has not read what is there now.
  await assert.rejects(agent.write('plan', 'x'), code('FS_NOT_OBSERVED'))
  await assert.rejects(agent.manage('purge', { path }))
})

test('an agent pins and moves notes, between folders and into the user\'s library', async () => {
  const { agent, mine, library, text } = await start()
  const own = (await agent.write('plan', '# Plan')).path
  const theirs = await mine('a.md', 'mine')
  await agent.manage('create_folder', { name: 'Work' })
  await assert.rejects(agent.manage('create_folder', { name: 'Work' }), refused('FOLDER_EXISTS', /pick another name/))
  for (const name of ['a/b', ' ', '.a', 'a'.repeat(81)]) await assert.rejects(agent.manage('create_folder', { name }), refused('BAD_FOLDER_NAME', /1 to 80 characters, without a slash/))
  await agent.manage('create_folder', { name: ' Next week ' })
  assert.deepEqual((await agent.list()).folders, ['Next week', 'Work'])
  await agent.manage('delete_folder', { folder: 'Next week' })
  await agent.manage('pin', { path: theirs })
  const moved = (await agent.manage('move', { path: theirs, folder: 'Work' })).path!
  const kept = (await agent.manage('move', { path: own, folder: 'Work' })).path!
  assert.deepEqual([moved, kept], [join(library, 'Work/a.md'), join(library, 'Work/plan.md')])
  await assert.rejects(agent.manage('move', { path: moved, folder: 'Missing' }), code('NO_FOLDER'))
  // Where it already is, nothing changes: the agent wrote this version.
  const { path } = await agent.write('plan', 'the next plan')
  assert.equal(path, own)
  assert.equal(await text(kept), '# Plan')

  await agent.manage('rename_folder', { folder: 'Work', name: 'Archive' })
  assert.deepEqual((await agent.list({ folder: 'Archive' })).notes.map(note => [note.title, note.pinned]), [['mine', true], ['Plan', false]])
  await agent.manage('unpin', { path: join(library, 'Archive/a.md') })
  assert.deepEqual((await agent.list({ in: 'mine' })).notes.map(note => note.pinned), [false, false])

  // One of the notes is not what the agent has read any more. Only the user knows about the other.
  const read = join(library, 'Archive/a.md')
  await agent.read(read)
  await writeFile(read, 'mine, and more')
  await assert.rejects(agent.manage('delete_folder', { folder: 'Archive' }), refused('FS_STALE_VERSION', /Archive\/a\.md" changed since.*\n\nmine, and more$/s))
  await writeFile(read, 'mine')
  await agent.read(read)
  assert.deepEqual(await agent.manage('delete_folder', { folder: 'Archive' }), { trashed: 2, path: join(library, '.trash/Archive/a.md') })
  const { folders, notes } = await agent.list({ in: 'trash' })
  assert.deepEqual([folders, notes.map(note => [note.title, note.folder]).sort()], [[], [['Plan', 'Archive'], ['mine', 'Archive']]])
  assert.equal((await agent.manage('restore', { path: notes.find(note => note.title === 'mine')!.path })).path, join(library, 'Archive/a.md'))
  await writeFile(join(library, 'Archive/photo.raw'), '')
  await assert.rejects(agent.manage('delete_folder', { folder: 'Archive' }), refused('FOLDER_HAS_FILES', /in the trash now/))
})

test('an agent adds pictures to notes of both shelves', async () => {
  const { root, agent, library, text } = await start()
  await writeFile(join(root, 'chart.png'), PNG)
  await writeFile(join(root, 'chart.txt'), 'no picture')
  await writeFile(join(root, 'big.png'), PNG)
  await truncate(join(root, 'big.png'), MAX_IMAGE_BYTES + 1)
  await mkdir(join(library, 'Work'))
  const own = (await agent.write('plan', 'x')).path
  const theirs = (await agent.call<{ path: string }>('note_write', { folder: 'Work', content: 'x' })).path
  for (const path of [own, theirs]) {
    const { address } = await agent.manage('add_picture', { path, file: 'chart.png' })
    assert.deepEqual(await readFile(join(dirname(path), address!)), PNG)
    await agent.edit(path, 'x', `![chart](${address})`)
    assert.match(await text(path), /^!\[chart\]\((?:\.\.\/)?\.assets\/[0-9a-f]{16}\.png\)$/)
    await assert.rejects(agent.manage('add_picture', { path, file: 'chart.txt' }), refused('NOT_AN_IMAGE', /PNG, JPEG/))
    await assert.rejects(agent.manage('add_picture', { path, file: 'big.png' }), refused('IMAGE_TOO_LARGE', /at most/))
    await assert.rejects(agent.manage('add_picture', { path, file: 'missing.png' }), refused('FS_NOT_FOUND', /missing\.png/))
  }
})

test('the list tells the shelves apart, searches, and comes in parts', async () => {
  const { root, base, agent, mine, workspaces, shown } = await start()
  const other = join(base, 'other')
  await mkdir(join(other, '.dsh/notes'), { recursive: true })
  await writeFile(join(other, '.dsh/notes/elsewhere.md'), 'of another project')
  workspaces.push({ path: other, title: 'other' })
  const dated = async (path: string, day: number): Promise<string> => { await utimes(path, new Date(day * 864e5), new Date(day * 864e5)); return path }
  await dated(join(other, '.dsh/notes/elsewhere.md'), 1)
  await dated((await agent.write('plan', '# Plan\n\nthe needle')).path, 2)
  await dated(await mine('top.md', ''), 3)
  const pinned = await dated(await mine('Work/a.md', '# In Work\n\nbody'), 4)
  await dated(await mine('Work/Deep/b.md', '# Deep'), 5)
  await agent.manage('pin', { path: pinned })
  const gone = await mine('gone.md', '# Gone, with a Needle')
  await agent.read(gone)
  await agent.manage('trash', { path: gone })

  const titles = async (args: object = {}): Promise<string[]> => (await agent.list(args)).notes.map(note => note.title)
  assert.deepEqual(await titles(), ['In Work', 'Deep', 'top', 'Plan', 'of another project'])
  assert.deepEqual(await titles({ in: 'mine' }), ['In Work', 'Deep', 'top'])
  assert.deepEqual(await titles({ in: 'agents' }), ['Plan', 'of another project'])
  assert.deepEqual(await titles({ in: 'trash' }), ['Gone, with a Needle'])
  assert.deepEqual(await titles({ folder: 'Work' }), ['In Work'])
  assert.deepEqual(await titles({ folder: '' }), ['top'])
  assert.deepEqual(await titles({ query: 'NEEDLE' }), ['Plan'])
  assert.deepEqual(await titles({ query: 'needle', in: 'trash' }), ['Gone, with a Needle'])
  assert.deepEqual(await titles({ limit: 2 }), ['In Work', 'Deep'])
  assert.deepEqual(await titles({ limit: 2, offset: 4 }), ['of another project'])

  const all = await agent.list()
  assert.deepEqual([all.total, all.folders], [5, ['Work', 'Work/Deep']])
  assert.deepEqual(all.notes[0], { path: pinned, title: 'In Work', snippet: 'body', folder: 'Work', updated: '1970-01-05T00:00:00.000Z', pinned: true })
  assert.deepEqual([all.notes[3]?.workspace, all.notes[3]?.folder, all.notes[4]?.workspace], [root, undefined, other])
  assert.equal((await agent.list({ in: 'trash' })).notes[0]?.deleted?.slice(0, 4), String(new Date().getFullYear()))
  const part = { limit: 1, offset: 1 }
  assert.match(shown('note_list', part, await agent.list(part)), /^5 notes, 2 to 2 shown\nFolders of the user's notes: Work, Work\/Deep\n\nDeep\n\/.*b\.md\nupdated 1970-01-06/)

  await assert.rejects(agent.list({ folder: 'Missing' }), refused('NO_FOLDER', /note_list/))
  for (const args of [{ folder: 'Work', in: 'agents' }, { limit: 0 }, { offset: -1 }, { in: 'elsewhere' }]) await assert.rejects(agent.list(args), code('INVALID_ARGS'))
})

test('a note of another workspace can be changed like the page can', async () => {
  const { base, agent, workspaces, text } = await start()
  const other = join(base, 'other')
  const path = join(other, '.dsh/notes/theirs.md')
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, 'draft')
  // A path that no list of notes has is any file.
  await agent.read(path)
  await assert.rejects(agent.edit(path, 'draft', 'x'), refused('NOT_A_NOTE', /note_list/))
  workspaces.push({ path: other, title: 'other' })
  await agent.edit(path, 'draft', 'edited')
  assert.equal(await text(path), 'edited')
})

test('a workspace dsh does not list has its notes listed too', async () => {
  const { root, base, agent, file } = await start()
  const state = join(base, 'home/state/dsh-plugin-agent-note/index.json')
  await agent.list()
  // Nothing to remember it for.
  await assert.rejects(stat(state), code('ENOENT'))
  await mkdir(dirname(file('plan')), { recursive: true })
  await writeFile(file('plan'), 'by the write tool')
  assert.deepEqual((await agent.list()).notes.map(note => [note.title, note.workspace]), [['by the write tool', root]])
})

test('a relative path starts at the workspace', async () => {
  const { agent, file, text } = await start()
  await agent.write('plan', 'draft')
  await agent.edit('.dsh/notes/plan.md', 'draft', 'edited')
  assert.equal(await text(file('plan')), 'edited')
})

test('wrong arguments are refused with what is right', async () => {
  const { root, agent, mine, session } = await start()
  const { path } = await agent.write('plan', 'draft')
  await writeFile(join(root, 'README.md'), 'readme')
  await mine('sub/a.txt', 'no note')
  for (const args of [{}, { name: 'a', folder: '' }, { name: 'a', path }, { folder: '', path }]) {
    await assert.rejects(agent.call('note_write', { content: 'x', ...args }), refused('INVALID_ARGS', /exactly one of name, folder and path/))
  }
  await assert.rejects(agent.write('../escape', 'x'), refused('INVALID_ARGS', /name must start with/))
  for (const args of [{ action: 'pin' }, { action: 'move', path }, { action: 'trash', path, folder: '' }, { action: 'create_folder', name: 'a', path }]) {
    await assert.rejects(agent.call('note_manage', args), refused('INVALID_ARGS', new RegExp(`${args.action} takes`)))
  }
  await assert.rejects(agent.edit(path, '', 'x'), refused('INVALID_ARGS', /old_string must not be empty/))
  await assert.rejects(agent.edit(path, 'x', 'x'), refused('INVALID_ARGS', /must differ/))
  await assert.rejects(agent.edit('  ', 'x', 'y'), code('INVALID_ARGS'))
  await agent.read('README.md')
  await assert.rejects(agent.edit('README.md', 'readme', 'x'), code('NOT_A_NOTE'))
  await assert.rejects(agent.manage('trash', { path: 'README.md' }), refused('NOT_A_NOTE', /note_list/))
  await assert.rejects(agent.manage('pin', { path: join(root, '.dsh/notes/missing.md') }), refused('FS_NOT_FOUND', /note_list/))
  for (const folder of ['', '..', 'missing']) await assert.rejects(agent.manage('delete_folder', { folder }), code('NO_FOLDER'), folder)
  await assert.rejects(session('unknown').list(), code('FS_NOT_FOUND'))
})

test('a note stays small enough to be opened', async () => {
  const { agent, mine, text } = await start()
  const full = 'x'.repeat(MAX_NOTE_BYTES - 2)
  await assert.rejects(agent.write('plan', `${full}é.`), code('FS_TOO_LARGE'))
  await assert.rejects(agent.call('note_write', { folder: '', content: `${full}é.` }), code('FS_TOO_LARGE'))
  const path = await mine('a.md', `${full}ab`)
  await agent.read(path)
  await assert.rejects(agent.edit(path, 'a', 'aa'), code('FS_TOO_LARGE'))
  await agent.edit(path, 'ab', 'é')
  await agent.edit(path, 'é', 'a')
  await assert.rejects(agent.edit(path, 'x', 'xx', true), code('FS_TOO_LARGE'))
  assert.equal((await text(path)).length, MAX_NOTE_BYTES - 1)
})

test('notes behind a link are guarded like any other', async () => {
  const { root, agent, session, file, target, text } = await start()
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

test('a link cannot take an agent out of its workspace, unless it may write anywhere', async () => {
  const { root, base, agent, policy, file, library } = await start()
  const outside = join(base, 'outside')
  await mkdir(join(root, '.dsh'))
  await mkdir(outside)
  await writeFile(join(outside, 'secret.md'), 'secret')
  await symlink(outside, dirname(file('plan')))
  const path = join(await realpath(outside), 'secret.md')
  await agent.list()
  await agent.read(path)
  await assert.rejects(agent.edit(path, 'secret', 'x'), refused('FORBIDDEN', /leads out of the workspace/))
  for (const [action, args] of [['trash', {}], ['move', { folder: '' }], ['pin', {}]] as const) await assert.rejects(agent.manage(action, { path, ...args }), code('FORBIDDEN'))
  assert.deepEqual([await readdir(outside), await readdir(library)], [['secret.md'], []])
  policy.mode = 'danger-full-access'
  await agent.edit(path, 'secret', 'changed')
  assert.equal(await readFile(path, 'utf8'), 'changed')
})

test('a link in the place of the trash takes no note out of its shelf', async () => {
  const { base, agent, file } = await start()
  const { path } = await agent.write('plan', 'draft')
  await mkdir(join(base, 'outside'))
  await symlink(join(base, 'outside'), join(dirname(path), '.trash'))
  await assert.rejects(agent.manage('trash', { path }), code('FORBIDDEN'))
  assert.deepEqual([await readFile(file('plan'), 'utf8'), await readdir(join(base, 'outside'))], ['draft', []])
})

test('a note the user moved away is gone for the agent', async () => {
  const { base, agent, file } = await start()
  const { path } = await agent.write('plan', 'draft')
  await rename(path, join(base, 'kept-by-the-user.md'))
  await assert.rejects(agent.edit(path, 'draft', 'x'), code('FS_NOT_FOUND'))
  await assert.rejects(agent.write('plan', 'x'), code('FS_STALE_VERSION'))
  await assert.rejects(stat(file('plan')), code('ENOENT'))
})

/** What a conversation makes of a call that another program has made for the agent. */
function readBridged(tool: string, input: object, text: string): readonly NoteDeed[] {
  const { start, update } = noteDeeds as unknown as Record<'start' | 'update', (context: object, match: object) => { readonly deeds: readonly NoteDeed[] }>
  const state = start({}, { event: { type: 'tool/call', data: { callId: 'c', name: 'agy_tool', arguments: JSON.stringify({ tool, input }) } } })
  return update({ state }, { event: { type: 'tool/result', data: { message: { source: { callId: 'c' }, content: [{ type: 'text', text }] } } } }).deeds
}

test('a conversation learns which note a call was about, and what it did', async () => {
  const { base, agent, file, onRecord, shown } = await start()
  const did = async (name: string, args: Record<string, unknown>): Promise<unknown> => {
    const value = await agent.call(name, args)
    const record = onRecord(name, args, value) as OnRecord
    // Of an agent that comes through another program, only the reply is there to tell it by.
    const deeds = readBridged(name, args, shown(name, args, value))
    const { did, path, from, count = 1 } = record
    if (did === undefined || did === 'emptied') assert.deepEqual(deeds, [])
    else assert.deepEqual(deeds.map(({ did, path, from, count = 1 }) => ({ did, path, from, count })), [{ did, path, from, count }])
    return record
  }
  const path = file('plan')
  assert.deepEqual(await did('note_write', { name: 'plan', content: '# Plan\n\nStart' }), { path, title: 'Plan', did: 'wrote' })
  assert.deepEqual(await did('note_write', { path, content: '# Release\n\nStart' }), { path, title: 'Release', did: 'rewrote' })
  assert.deepEqual(await did('note_edit', { path, old_string: '# Release', new_string: '' }), { path, title: 'Start', did: 'edited', count: 1 })
  assert.deepEqual(await did('note_edit', { path, old_string: 't', new_string: 'T', replace_all: true }), { path, title: 'STarT', did: 'edited', count: 2 })
  await agent.edit(path, 'STarT', 'Start')
  assert.deepEqual(await did('note_comment', { action: 'ask', path, text: 'When?' }), { path, title: 'Start', did: 'asked' })
  assert.deepEqual(await did('note_comment', { action: 'list', path }), { path, title: 'Start' })
  const { comments } = await agent.comment('list', path)
  for (const outcome of ['changed', 'declined', 'question']) {
    assert.deepEqual(await did('note_comment', { action: 'reply', path, id: comments![0]!.id, outcome, text: 'x' }), { path, title: 'Start', did: outcome })
  }
  assert.deepEqual(await did('note_manage', { action: 'pin', path }), { path, title: 'Start' })
  assert.deepEqual(await did('note_list', {}), { total: 1 })
  const moved = join(base, 'home/data/dsh-plugin-agent-note/notes/plan.md')
  assert.deepEqual(await did('note_manage', { action: 'move', path, folder: '' }), { path: moved, title: 'Start', did: 'moved', from: path })
  await agent.read(moved)
  const trashed = join(moved, '../.trash/plan.md')
  assert.deepEqual(await did('note_manage', { action: 'trash', path: moved }), { path: trashed, title: 'Start', did: 'trashed', from: moved })
  assert.deepEqual(await did('note_manage', { action: 'restore', path: trashed }), { path: moved, title: 'Start', did: 'restored', from: trashed })
  assert.deepEqual(await did('note_manage', { action: 'create_folder', name: 'Work' }), {})
  assert.deepEqual(await did('note_manage', { action: 'delete_folder', folder: 'Work' }), { title: 'Work', count: 0 })
  await agent.manage('create_folder', { name: 'Work' })
  await agent.manage('move', { path: moved, folder: 'Work' })
  assert.deepEqual(await did('note_manage', { action: 'delete_folder', folder: 'Work' }), { path: join(moved, '../.trash/Work/plan.md'), title: 'Work', did: 'emptied', count: 1 })
})

test('a search finds what only the Markdown says, and cuts no sign in half', async () => {
  const { agent, mine } = await start()
  await mine('a.md', `# ${'x'.repeat(118)}🙂🙂\n\n${'y'.repeat(119)}🙂 and [the docs](https://example.com/guide)\n`)
  const [note] = (await agent.list({ query: 'example.com/GUIDE' })).notes
  assert.match(note!.snippet, /the docs\]\(https:\/\/example\.com\/guide\)$/)
  assert.equal(note!.title, `${'x'.repeat(118)}🙂`)
  assert.equal((await agent.list()).notes[0]!.snippet, 'y'.repeat(119))
  for (const query of ['', 'example', 'and']) for (const { title, snippet } of (await agent.list({ query })).notes) assert.ok(`${title}${snippet}`.isWellFormed())
})

test('a note is not deleted over the comments of the user, nor moved by a patch', async () => {
  const { url, agent, target } = await start()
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

test('a folder is not deleted over the comments of the user on any note in it', async () => {
  const { url, agent, mine, library, text } = await start()
  const change = (path: string, body: object): Promise<Response> => fetch(`${url}/margin?${new URLSearchParams({ path })}`, { method: 'POST', body: JSON.stringify(body) })
  const first = await mine('Work/a.md', 'first')
  const deep = await mine('Work/Later/z.md', 'deep')
  const { id } = await (await change(deep, { kind: 'add', text: 'why?' })).json() as { id: string }
  const remove = (): Promise<unknown> => agent.manage('delete_folder', { folder: 'Work' })
  // The agent is told which note, as the call names only the folder. The others stay as well.
  await assert.rejects(remove(), refused('UNANSWERED', /Work\/Later\/z\.md".*note_comment/))
  assert.deepEqual([await text(first), await text(deep)], ['first', 'deep'])
  assert.deepEqual((await agent.list({ in: 'trash' })).notes, [])

  // An answer is enough: whether the comment is done with is up to the user.
  await agent.comment('reply', deep, { id, outcome: 'question', text: 'shall it go?' })
  assert.deepEqual(await remove(), { trashed: 2, path: join(library, '.trash/Work/a.md') })
})

test('the user deletes a folder whatever comments there are', async () => {
  const { url, agent, mine } = await start()
  const path = await mine('Work/a.md', 'text')
  const post = (address: string, body: object): Promise<Response> => fetch(`${url}/${address}`, { method: 'POST', body: JSON.stringify(body) })
  await post(`margin?${new URLSearchParams({ path })}`, { kind: 'add', text: 'why?' })
  assert.equal((await post('change', { kind: 'deleteFolder', folder: 'Work' })).status, 200)
  assert.equal((await agent.list({ in: 'trash' })).notes.length, 1)
})

test('notes behind a link are guarded before anyone has looked at notes', async () => {
  const { root, agent, target, workspaces } = await setupLinked()
  workspaces.push({ path: root, title: 'workspace' })
  await assert.rejects(agent.deleteIntent(await target('docs/plan.md')), code('FS_PERMISSION_DENIED'))
  await assert.rejects(agent.writeIntent(await target('docs/.plan.md.json')), code('FS_PERMISSION_DENIED'))
})

async function setupLinked() {
  const host = await setup()
  await mkdir(join(host.root, 'docs'))
  await mkdir(join(host.root, '.dsh'))
  await symlink(join(host.root, 'docs'), join(host.root, '.dsh/notes'))
  await writeFile(join(host.root, 'docs/plan.md'), 'draft')
  return { ...host, agent: host.session('a') }
}

test('notes behind a link are guarded in a workspace that came later', async () => {
  const { root, agent, target, workspaces } = await setupLinked()
  await agent.writeIntent(await target('other.txt'))
  workspaces.push({ path: root, title: 'workspace' })
  await assert.rejects(agent.deleteIntent(await target('.dsh/notes/plan.md')), code('FS_PERMISSION_DENIED'))
  await assert.rejects(agent.deleteIntent(await target('docs/plan.md')), code('FS_PERMISSION_DENIED'))
})

test('an agent writes a note the user has started and not written in yet, and no others that are not there', async () => {
  const { agent, library, text, file, onRecord } = await start()
  await mkdir(join(library, 'Work'))
  const path = join(library, 'Work/20261224-090000000.md')
  const args = { path, content: '# This week' }
  const written = await agent.call<object>('note_write', args)
  assert.deepEqual(written, { path, title: 'This week', operation: 'create' })
  assert.deepEqual(onRecord('note_write', args, written), { path, title: 'This week', did: 'wrote' })
  assert.equal(await text(path), '# This week')
  assert.equal((await agent.call<{ operation: string }>('note_write', { path, content: '# Next week' })).operation, 'update')
  for (const other of [join(library, 'Missing/a.md'), join(library, '.trash/a.md'), join(library, 'a.txt'), join(library, '.a.md'), file('none')]) {
    await assert.rejects(agent.call('note_write', { path: other, content: 'x' }), refused('FS_NOT_FOUND', /note_list/), other)
  }
  // One that was there is not started again.
  await rename(path, join(library, 'moved.md'))
  await assert.rejects(agent.call('note_write', { path, content: 'x' }))
})
