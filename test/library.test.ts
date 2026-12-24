/** Note management through the page API, over real HTTP and real files. */
import assert from 'node:assert/strict'
import { chmod, mkdir, readFile, readdir, rename, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises'
import { basename, dirname, join, relative } from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { whereIn } from '../src/client/begun.ts'
import { NoteLibrary } from '../src/library.ts'
import { MINE, type NoteChange, type NoteList } from '../src/shared.ts'
import { setup } from './host.ts'

async function pages() {
  const host = await setup()
  const call = async (method: string, path: string, body?: object): Promise<{ status: number; body: Record<string, string> }> => {
    const response = await fetch(`${host.url}${path}`, { method, ...body === undefined ? {} : { body: JSON.stringify(body) } })
    return { status: response.status, body: await response.json() as Record<string, string> }
  }
  const ok = async (method: string, path: string, body?: object): Promise<Record<string, string>> => {
    const result = await call(method, path, body)
    assert.equal(result.status, 200, JSON.stringify(result.body))
    return result.body
  }
  const list = async (query = ''): Promise<NoteList> => await ok('GET', `/notes?q=${encodeURIComponent(query)}`) as unknown as NoteList
  const { library } = await list()
  return {
    ...host, call, ok, list, library,
    change: (change: NoteChange) => ok('POST', '/change', change),
    refuse: async (change: object) => (await call('POST', '/change', change)).body.code,
    /** Create one of the user's notes. */
    note: async (path: string, text: string) => {
      await ok('PUT', `/note?path=${encodeURIComponent(join(library, path))}`, { text })
      return join(library, path)
    },
  }
}

test('the two kinds of notes are listed apart, with the first line as the title', async () => {
  const { list, note, session, root, library } = await pages()
  await note('20261223-010203.md', '# 买菜 **清单**\n\n- [ ] 鸡蛋\n- [x] 牛奶\n')
  await session('a').write('deploy-plan', '---\ntags: x\n---\n\n先停写，再迁移 `users` 表。\n\n下一步')
  await session('a').write('empty', '')
  const { notes, workspaces } = await list()
  assert.deepEqual(notes.map(({ shelf, folder, title, snippet }) => ({ shelf, folder, title, snippet })).sort((a, b) => a.title.localeCompare(b.title, 'en')), [
    { shelf: root, folder: '', title: 'empty', snippet: '' },
    { shelf: MINE, folder: '', title: '买菜 清单', snippet: '鸡蛋 牛奶' },
    { shelf: root, folder: '', title: '先停写，再迁移 users 表。', snippet: '下一步' },
  ].sort((a, b) => a.title.localeCompare(b.title, 'en')))
  // The workspace is not one dsh lists; writing a note there was enough.
  assert.deepEqual(workspaces, [{ root, title: 'workspace' }])
  assert.equal(library.endsWith('/data/dsh-plugin-agent-note/notes'), true)
})

test('search reads the whole note and shows where it matched', async () => {
  const { list, note, session } = await pages()
  await note('a.md', `# One\n\n${'filler\n\n'.repeat(400)}the Needle is here`)
  await note('b.md', '# Two')
  await session('a').write('needle-work', 'nothing in the text')
  const { notes } = await list(' needle ')
  assert.deepEqual(notes.map(({ title, snippet }) => [title, snippet]).sort(), [['One', 'the Needle is here'], ['nothing in the text', '']])
})

test('saving checks the version, and creating never replaces a note', async () => {
  const { note, call, ok } = await pages()
  const url = `/note?path=${encodeURIComponent(await note('a.md', 'one'))}`
  const { version } = await ok('GET', url)
  assert.equal((await call('PUT', url, { text: 'created again' })).status, 409)
  await ok('PUT', url, { text: 'two', version })
  assert.equal((await call('PUT', url, { text: 'three', version })).status, 409)
  assert.equal((await ok('GET', url)).text, 'two')
})

test('moving keeps the date and the pin, and never replaces another note', async () => {
  const { list, note, change } = await pages()
  await change({ kind: 'createFolder', name: '工作' })
  const taken = await note('工作/a.md', 'taken')
  const path = await note('a.md', 'moved')
  await utimes(path, new Date(1e12), new Date(1e12))
  await change({ kind: 'pin', path, pinned: true })
  const moved = await change({ kind: 'move', path, folder: '工作' })
  assert.equal(moved.path, join(dirname(taken), 'a-2.md'))
  const { notes, folders } = await list()
  assert.deepEqual(folders, ['工作'])
  assert.deepEqual(notes.map(row => [row.title, row.folder, row.pinned]).sort(), [['moved', '工作', true], ['taken', '工作', false]])
  assert.equal(notes.find(row => row.title === 'moved')?.updatedAt, 1e12)
  assert.deepEqual(await change({ kind: 'move', path: moved.path!, folder: '工作' }), moved)
})

test('a deleted note waits in the trash, read-only, until it is restored or purged', async () => {
  const { list, note, change, refuse, call } = await pages()
  await change({ kind: 'createFolder', name: 'Work' })
  const path = await note('Work/a.md', 'text')
  await change({ kind: 'pin', path, pinned: true })
  assert.equal(await refuse({ kind: 'purge', paths: [path] }), 'NOT_IN_TRASH')
  const trashed = (await change({ kind: 'trash', path })).path!
  const [row] = (await list()).notes
  assert.deepEqual([row?.path, row?.folder, row?.pinned, Math.abs(Date.now() - (row?.deletedAt ?? 0)) < 5000], [trashed, 'Work', false, true])
  assert.equal((await call('GET', `/note?path=${encodeURIComponent(trashed)}`)).body.text, 'text')
  assert.equal((await call('PUT', `/note?path=${encodeURIComponent(trashed)}`, { text: 'x' })).body.code, 'IN_TRASH')
  assert.equal(await refuse({ kind: 'move', path: trashed, folder: '' }), 'IN_TRASH')

  await change({ kind: 'deleteFolder', folder: 'Work' })
  assert.equal((await change({ kind: 'restore', path: trashed })).path, path)
  assert.equal(await readFile(path, 'utf8'), 'text')
  await change({ kind: 'purge', paths: [(await change({ kind: 'trash', path })).path!] })
  assert.deepEqual((await list()).notes, [])
})

test('agents\' notes can be deleted, restored and moved into the user\'s library', async () => {
  const { list, change, session, file, library } = await pages()
  const agent = session('a')
  const { path } = await agent.write('plan', '# Plan')
  const trashed = (await change({ kind: 'trash', path })).path!
  assert.equal((await list()).notes[0]?.deletedAt !== undefined, true)
  assert.equal((await change({ kind: 'restore', path: trashed })).path, path)
  assert.equal((await change({ kind: 'move', path, folder: '' })).path, join(library, 'plan.md'))
  assert.equal((await list()).notes[0]?.shelf, MINE)
  // The agent learns that its note is gone before it can write there again.
  assert.equal((await agent.write('plan', 'next').catch((error: { code: string }) => error.code)), 'FS_STALE_VERSION')
  assert.deepEqual(await readdir(dirname(file('plan'))), ['.trash'])
})

test('folders are renamed with their pins, and deleted into the trash', async () => {
  const { list, note, change, refuse, library } = await pages()
  await change({ kind: 'createFolder', name: 'work' })
  await change({ kind: 'createFolder', name: 'Home' })
  await change({ kind: 'pin', path: await note('work/a.md', 'a'), pinned: true })
  assert.equal(await refuse({ kind: 'createFolder', name: 'Home' }), 'FOLDER_EXISTS')
  assert.equal(await refuse({ kind: 'renameFolder', folder: 'work', name: 'Home' }), 'FOLDER_EXISTS')
  await change({ kind: 'renameFolder', folder: 'work', name: 'Work' })
  assert.deepEqual((await list()).notes.map(row => [row.folder, row.pinned]), [['Work', true]])

  await writeFile(join(library, 'Work', '.DS_Store'), '')
  await writeFile(join(library, 'Home', 'photo.png'), '')
  await change({ kind: 'deleteFolder', folder: 'Work' })
  assert.equal(await refuse({ kind: 'deleteFolder', folder: 'Home' }), 'FOLDER_HAS_FILES')
  const after = await list()
  assert.deepEqual([after.folders, after.notes.map(row => [row.title, row.deletedAt !== undefined])], [['Home'], [['a', true]]])
  assert.equal((await stat(join(library, 'Home', 'photo.png'))).isFile(), true)
})

test('nothing outside the notes can be named', async () => {
  const { base, root, library, call, refuse, note, session } = await pages()
  await session('a').write('plan', 'x')
  const inside = await note('a.md', 'mine')
  const secret = join(base, 'secret.md')
  await writeFile(secret, 'secret')
  await symlink(secret, join(library, 'link.md'))
  await symlink(base, join(library, 'linked'))
  await mkdir(join(root, '.dsh/notes/sub'))
  for (const path of [
    '', 'a.md', secret, join(library, '../../../../secret.md'), join(library, 'link.md'), join(library, 'linked/secret.md'),
    join(library, 'a.txt'), join(library, '.hidden.md'), join(root, 'README.md'), join(root, '.dsh/notes/sub/x.md'), `${library}.md`,
  ]) {
    const query = `/note?path=${encodeURIComponent(path)}`
    assert.equal((await call('GET', query)).body.code, 'NOT_A_NOTE', path)
    assert.equal((await call('PUT', query, { text: 'x' })).body.code, 'NOT_A_NOTE', path)
    assert.equal(await refuse({ kind: 'trash', path }), 'NOT_A_NOTE', path)
  }
  for (const folder of ['..', '../..', 'linked', '.trash', 'missing']) {
    assert.equal(await refuse({ kind: 'move', path: inside, folder }), 'NO_FOLDER', folder)
  }
  for (const folder of ['', '.', '..']) assert.equal(await refuse({ kind: 'deleteFolder', folder }), 'NO_FOLDER', folder)
  for (const name of ['', '..', '.x', 'a/b', 'a\\b', ' ', undefined]) {
    assert.equal(await refuse({ kind: 'createFolder', name }), 'BAD_FOLDER_NAME', name)
  }
  assert.equal(await readFile(secret, 'utf8'), 'secret')
})

test('only the owner gets in, and a tab address is resolved to the note', async () => {
  const { call, ok, peer, session } = await pages()
  const { path } = await session('a').write('plan', 'x')
  assert.equal((await ok('GET', '/locate?session=a&path=.dsh/notes/plan.md')).path, path)
  assert.equal((await ok('GET', `/locate?session=a&path=${encodeURIComponent(path)}`)).path, path)
  assert.equal((await call('GET', '/locate?session=unknown&path=x')).status, 404)
  assert.equal((await call('GET', '/nothing')).status, 404)
  assert.equal((await fetch(`${(await setup()).url}/change`, { method: 'POST', body: 'not json' })).status, 400)
  peer.principal.kind = 'viewer'
  assert.equal((await call('GET', '/notes')).status, 403)
})

test('a page hears about changes by the page API, by agents and by other programs', async () => {
  const { url, note, session, library, file } = await pages()
  const gone = new AbortController()
  const response = await fetch(`${url}/changes`, { signal: gone.signal })
  let events = 0
  let pictures = 0
  const reading = (async () => {
    for await (const chunk of response.body!.pipeThrough(new TextDecoderStream())) {
      events += chunk.split('data:').length - 1
      pictures += chunk.split('data:pictures').length - 1
    }
  })().catch(() => {})
  /** Whether an action is announced; any number of events in a burst is fine. */
  const hears = async (what: string, act: () => Promise<unknown>): Promise<void> => {
    await sleep(300)
    const before = events
    await act()
    for (let waited = 0; events === before && waited < 3000; waited += 20) await sleep(20)
    assert.equal(events > before, true, what)
  }
  await hears('page', () => note('a.md', 'x'))
  await hears('agent', () => session('a').write('plan', 'x'))
  await hears('another program, in the library', async () => {
    await mkdir(join(library, 'new'))
    await writeFile(join(library, 'new/b.md'), 'x')
  })
  await hears('another program, in a workspace', () => writeFile(file('plan'), 'y'))
  assert.equal(pictures, 0)
  await hears('a picture', async () => {
    await mkdir(join(library, '.assets'))
    await writeFile(join(library, '.assets/a.png'), 'x')
  })
  await sleep(300)
  assert.equal(pictures > 0, true)
  gone.abort()
  await reading
})

test('a list has every note, also while one of them is being saved', async () => {
  const { list, note, ok } = await pages()
  await ok('POST', '/change', { kind: 'createFolder', name: 'Work' })
  const paths = await Promise.all(Array.from({ length: 10 }, (_, at) => note(`${at % 2 === 0 ? 'Work/' : ''}${at}.md`, 'text')))
  let isDone = false
  const saving = (async () => {
    let { version } = await ok('GET', `/note?path=${encodeURIComponent(paths[0]!)}`)
    for (let count = 0; count < 150; count += 1) ({ version } = await ok('PUT', `/note?path=${encodeURIComponent(paths[0]!)}`, { text: `text ${count}`, version }))
    isDone = true
  })()
  while (!isDone) {
    const { notes, folders } = await list()
    assert.deepEqual([notes.length, folders], [10, ['Work']])
  }
  await saving
})

test('a note that is moved while it is saved is there once, with all that was written', async () => {
  const { call, change, list, note, ok } = await pages()
  await ok('POST', '/change', { kind: 'createFolder', name: 'Work' })
  for (let round = 0; round < 40; round += 1) {
    const path = await note(`${round}.md`, 'old')
    const { version } = await ok('GET', `/note?path=${encodeURIComponent(path)}`)
    const save = call('PUT', `/note?path=${encodeURIComponent(path)}`, { text: 'new', version })
    if (round % 4 > 0) await sleep(round % 4)
    const moved = (await change({ kind: 'move', path, folder: 'Work' })).path!
    // A save that comes too late is refused, and the page keeps the text.
    const { status } = await save
    assert.deepEqual([status, await readFile(moved, 'utf8')], status === 200 ? [200, 'new'] : [status, 'old'])
    await assert.rejects(stat(path))
  }
  assert.equal((await list()).notes.length, 40)
})

test('one unreadable project hides neither its other notes nor anyone else\'s', async () => {
  const { base, list, note, session, file, workspaces } = await pages()
  await note('a.md', 'mine')
  await session('a').write('locked', 'secret')
  await session('a').write('open', 'readable')
  const other = join(base, 'other')
  await mkdir(join(other, '.dsh/notes'), { recursive: true })
  workspaces.push({ path: other, title: 'other' })
  await chmod(file('locked'), 0)
  await chmod(join(other, '.dsh/notes'), 0)
  const titles = async (query = ''): Promise<string[]> => (await list(query)).notes.map(({ title }) => title).sort()
  assert.deepEqual(await titles(), ['locked', 'mine', 'readable'])
  assert.deepEqual(await titles('lock'), ['locked'])
  await chmod(join(other, '.dsh/notes'), 0o755)
  await chmod(file('locked'), 0o644)
  assert.deepEqual(await titles(), ['mine', 'readable', 'secret'])
})

test('notes stay listed when dsh forgets the workspace', async () => {
  const { root, list, session, workspaces } = await pages()
  workspaces.push({ path: root, title: 'project' })
  await session('a').write('plan', 'a plan')
  assert.deepEqual((await list()).workspaces, [{ root, title: 'project' }])
  workspaces.length = 0
  assert.deepEqual((await list()).notes.map(({ title }) => title), ['a plan'])
})

test('an agent\'s new note does not take over the pin of the one it deleted', async () => {
  const { list, change, session } = await pages()
  const agent = session('a')
  const { path } = await agent.write('plan', 'one')
  await change({ kind: 'pin', path, pinned: true })
  await agent.manage('trash', { path })
  await agent.write('plan', 'two')
  assert.deepEqual((await list()).notes.filter(note => note.deletedAt === undefined).map(({ title, pinned }) => [title, pinned]), [['two', false]])
})

test('a page is told where notes went, whoever moved them', async () => {
  const { change, list, note, library, session } = await pages()
  const moves = async (): Promise<string[]> => (await list()).moved.map(({ from, to }) => [from, to].map(path => path.replace(`${library}/`, '')).join(' > '))
  const path = await note('a.md', '# A')
  await change({ kind: 'createFolder', name: 'Work' })
  await session('s').manage('move', { path, folder: 'Work' })
  assert.deepEqual(await moves(), ['a.md > Work/a.md'])
  await change({ kind: 'renameFolder', folder: 'Work', name: 'Done' })
  assert.deepEqual(await moves(), ['a.md > Done/a.md', 'Work > Done'])
  // What has left the folder is not with the others in it any more. It comes first, as a page goes through them in this order.
  const { path: trashed } = await change({ kind: 'trash', path: join(library, 'Done/a.md') })
  assert.deepEqual(await moves(), ['Work/a.md > .trash/Done/a.md', 'Done/a.md > .trash/Done/a.md', 'a.md > .trash/Done/a.md', 'Work > Done'])
  // It is back, so nobody has to look for it any more.
  await change({ kind: 'restore', path: trashed! })
  assert.deepEqual(await moves(), ['.trash/Done/a.md > Done/a.md', 'Work/a.md > Done/a.md', 'a.md > Done/a.md', 'Work > Done'])
  // Another folder of that name is there now, and new notes in it do not go after the first one.
  await change({ kind: 'createFolder', name: 'Work' })
  assert.deepEqual(await moves(), ['.trash/Done/a.md > Done/a.md', 'Work/a.md > Done/a.md', 'a.md > Done/a.md'])
  await change({ kind: 'renameFolder', folder: 'Work', name: 'Old' })
  // A folder is there again as well once a note is back in it.
  const path2 = await note('Done/b.md', '# B')
  const { path: other } = await change({ kind: 'trash', path: path2 })
  await change({ kind: 'renameFolder', folder: 'Done', name: 'Later' })
  await change({ kind: 'restore', path: other! })
  assert.deepEqual((await moves()).filter(move => move.startsWith('Done >')), [])
})

test('an address from long ago leads to where the note is now', async () => {
  const { change, ok, note, session, library, root } = await pages()
  await session('a').write('plan', '# Plan')
  const at = async (path: string): Promise<string | undefined> => (await ok('GET', `/locate?session=a&path=${encodeURIComponent(path)}`)).path
  const path = await note('a.md', '# A')
  assert.equal(await at(path), path)
  await change({ kind: 'createFolder', name: 'Work' })
  await change({ kind: 'move', path, folder: 'Work' })
  await change({ kind: 'renameFolder', folder: 'Work', name: 'Done' })
  assert.equal(await at(path), join(library, 'Done/a.md'))
  assert.equal(await at(join(library, 'Work/a.md')), join(library, 'Done/a.md'))
  const { path: trashed } = await change({ kind: 'trash', path: join(library, 'Done/a.md') })
  assert.equal(await at(path), trashed)
  await change({ kind: 'restore', path: trashed! })
  assert.equal(await at(path), join(library, 'Done/a.md'))
  // Another one is there now, whoever has written it.
  await writeFile(path, '# Another')
  assert.equal(await at(path), path)
  // An agent's note can go into the library, also when it is named from the root of the workspace.
  const { path: kept } = await change({ kind: 'move', path: join(root, '.dsh/notes/plan.md'), folder: '' })
  assert.equal(await at('.dsh/notes/plan.md'), kept)
  assert.equal(await at('.dsh/notes/never.md'), join(root, '.dsh/notes/never.md'))
})

test('an address in a folder that was renamed still leads to the note once another folder has the name', async () => {
  // It is back because the user makes one, because a note that was in it is restored, or because an agent makes one.
  for (const again of ['made', 'restored', 'by an agent'] as const) {
    const { change, ok, note, session, library } = await pages()
    const at = async (path: string): Promise<string> => relative(library, (await ok('GET', `/locate?session=a&path=${encodeURIComponent(join(library, path))}`)).path!)
    await session('a').write('plan', '# Plan')
    await change({ kind: 'createFolder', name: 'Work' })
    await note('Work/a.md', '# A')
    await note('Work/b.md', '# B')
    const { path: trashed } = await change({ kind: 'trash', path: join(library, 'Work/a.md') })
    await change({ kind: 'renameFolder', folder: 'Work', name: 'Projects' })
    assert.equal(await at('Work/b.md'), 'Projects/b.md', again)
    if (again === 'made') await change({ kind: 'createFolder', name: 'Work' })
    if (again === 'restored') await change({ kind: 'restore', path: trashed! })
    if (again === 'by an agent') await session('a').manage('create_folder', { name: 'Work' })
    assert.equal(await at('Work/b.md'), 'Projects/b.md', again)
    // What is new in there is what an address to it means.
    await session('a').manage('move', { path: await note('b.md', '# Another'), folder: 'Work' })
    assert.equal(await at('Work/b.md'), 'Work/b.md', again)
    // The first one can go on from where it is.
    await change({ kind: 'renameFolder', folder: 'Projects', name: 'Archive' })
    assert.deepEqual([await at('Projects/b.md'), await at('Work/b.md')], ['Archive/b.md', 'Work/b.md'], again)
  }
})

test('an address leads to a note that has left its folder, whatever becomes of the folder', async () => {
  for (const kind of ['move', 'trash'] as const) for (const again of ['made', 'renamed back'] as const) {
    const { change, ok, session, library, root } = await pages()
    const at = async (): Promise<string> => relative(library, (await ok('GET', '/locate?session=a&path=.dsh/notes/plan.md')).path!)
    await session('a').write('plan', '# Plan')
    for (const name of ['Work', 'Other']) await change({ kind: 'createFolder', name })
    const { path } = await change({ kind: 'move', path: join(root, '.dsh/notes/plan.md'), folder: 'Work' })
    await change(kind === 'move' ? { kind, path: path!, folder: 'Other' } : { kind, path: path! })
    const there = kind === 'move' ? 'Other/plan.md' : '.trash/Work/plan.md'
    await change({ kind: 'renameFolder', folder: 'Work', name: 'Old' })
    assert.equal(await at(), there)
    await change(again === 'made' ? { kind: 'createFolder', name: 'Work' } : { kind: 'renameFolder', folder: 'Old', name: 'Work' })
    assert.equal(await at(), there, `${kind}, ${again}`)
  }
})

test('an address leads to a note whose folder another program has given a name for a while', async () => {
  for (const name of ['Projects', 'work']) {
    const { change, ok, session, library, root } = await pages()
    const at = async (): Promise<string> => relative(library, (await ok('GET', '/locate?session=a&path=.dsh/notes/plan.md')).path!)
    await session('a').write('plan', '# Plan')
    await change({ kind: 'createFolder', name: 'Work' })
    await change({ kind: 'move', path: join(root, '.dsh/notes/plan.md'), folder: 'Work' })
    await rename(join(library, 'Work'), join(library, name))
    await change({ kind: 'renameFolder', folder: name, name: 'Work' })
    assert.equal(await at(), 'Work/plan.md', name)
  }
})

test('to rename a folder with many notes takes no longer, and no address is forgotten for it', async () => {
  const { change, list, ok, note, library } = await pages()
  const at = async (path: string): Promise<string> => relative(library, (await ok('GET', `/locate?session=a&path=${encodeURIComponent(join(library, path))}`)).path!)
  await change({ kind: 'trash', path: await note('x.md', '# X') })
  await change({ kind: 'createFolder', name: '0' })
  await Promise.all(Array.from({ length: 300 }, (_, index) => writeFile(join(library, '0', `${index}.md`), `# ${index}`)))
  const start = performance.now()
  for (const index of [0, 1, 2, 3, 4]) await change({ kind: 'renameFolder', folder: `${index}`, name: `${index + 1}` })
  // One entry for each name the folder has had, and none for the notes in it. With those, each time took seconds.
  assert.equal((await list()).moved.length, 6)
  assert.ok(performance.now() - start < 3000)
  assert.deepEqual([await at('x.md'), await at('0/7.md'), await at('3/299.md')], ['.trash/x.md', '5/7.md', '5/299.md'])
  // Other folders get the name, and it is said of each note where it is.
  await change({ kind: 'createFolder', name: '0' })
  assert.deepEqual([await at('x.md'), await at('0/7.md'), await at('3/299.md')], ['.trash/x.md', '5/7.md', '5/299.md'])
})

test('an address leads to its note also when the folder has its name in another case', async (t) => {
  const { change, ok, list, note, library } = await pages()
  await change({ kind: 'createFolder', name: 'work' })
  // To other disks these are two folders.
  if (await stat(join(library, 'WORK')).catch(() => undefined) === undefined) return t.skip('this disk tells them apart')
  const at = async (path: string): Promise<string> => relative(library, (await ok('GET', `/locate?session=a&path=${encodeURIComponent(join(library, path))}`)).path!)
  await change({ kind: 'createFolder', name: 'Other' })
  const [a, b] = [await note('work/a.md', '# A'), await note('work/b.md', '# B'), await note('work/c.md', '# C')]
  await change({ kind: 'trash', path: a! })
  await change({ kind: 'move', path: b!, folder: 'Other' })
  await change({ kind: 'renameFolder', folder: 'work', name: 'Work' })
  assert.deepEqual([await at('work/a.md'), await at('work/b.md'), await at('work/c.md')], ['.trash/work/a.md', 'Other/b.md', 'Work/c.md'])
  // What a change answers is what the list says, although the trash has the folder by its first name.
  const listed = async (path: string | undefined): Promise<boolean> => (await list()).notes.some(note => note.path === path)
  const { path: trashed } = await change({ kind: 'trash', path: join(library, 'Work/c.md') })
  assert.ok(await listed(trashed), trashed)
  const { path: back } = await change({ kind: 'restore', path: trashed! })
  assert.ok(await listed(back), back)
  assert.equal(await at('work/c.md'), 'Work/c.md')
})

test('an address does not lead to another note that has come to where its own one is gone for good', async () => {
  for (const gone of ['purged', 'deleted by another program'] as const) {
    const { change, ok, note, session, library, root } = await pages()
    const at = async (): Promise<string> => relative(library, (await ok('GET', '/locate?session=a&path=.dsh/notes/plan.md')).path!)
    const plan = join(root, '.dsh/notes/plan.md')
    await session('a').write('plan', '# First')
    const { path } = await change({ kind: 'move', path: plan, folder: '' })
    assert.equal(await at(), 'plan.md')
    if (gone === 'purged') await change({ kind: 'purge', paths: [(await change({ kind: 'trash', path: path! })).path!] })
    else await rm(path!)
    // One of the same name goes there, as agents of several projects have them.
    await change({ kind: 'createFolder', name: 'Work' })
    await note('Work/plan.md', '# Second')
    const { path: second } = await change({ kind: 'move', path: join(library, 'Work/plan.md'), folder: '' })
    assert.equal(second, path, gone)
    await assert.rejects(stat(join(library, await at())), gone)
    const { path: trashed } = await change({ kind: 'trash', path: second! })
    await assert.rejects(stat(join(library, await at())), gone)
    await change({ kind: 'restore', path: trashed! })
    await assert.rejects(stat(join(library, await at())), gone)
  }
})

test('a folder another program has made does not get in the way of older addresses', async () => {
  const { change, list, ok, note, library } = await pages()
  const at = async (path: string): Promise<string> => relative(library, (await ok('GET', `/locate?session=a&path=${encodeURIComponent(join(library, path))}`)).path!)
  const inList = async (path: string): Promise<string> => relative(library, whereIn(await list(), join(library, path)))
  // In a folder: the one in it had another name, which is used again, before the outer one gets another name.
  await mkdir(join(library, 'Work/Sub'), { recursive: true })
  await note('Work/Sub/m.md', '# M')
  await change({ kind: 'renameFolder', folder: 'Work/Sub', name: 'Sub2' })
  await mkdir(join(library, 'Work/Sub'))
  await writeFile(join(library, 'Work/Sub/n.md'), '# N')
  assert.deepEqual([await at('Work/Sub/m.md'), await inList('Work/Sub/m.md'), await at('Work/Sub/n.md')], ['Work/Sub2/m.md', 'Work/Sub2/m.md', 'Work/Sub/n.md'])
  await change({ kind: 'renameFolder', folder: 'Work', name: 'Old' })
  assert.deepEqual([await at('Work/Sub/m.md'), await inList('Work/Sub/m.md'), await at('Work/Sub/n.md')], ['Old/Sub2/m.md', 'Old/Sub2/m.md', 'Old/Sub/n.md'])
  // Into it: a note goes to a folder in one that has the first name of the folder it comes from.
  await note('Old/a.md', '# A')
  await note('Old/b.md', '# B')
  await mkdir(join(library, 'Work/2026'), { recursive: true })
  await change({ kind: 'move', path: join(library, 'Old/a.md'), folder: 'Work/2026' })
  assert.deepEqual([await at('Work/a.md'), await at('Old/a.md'), await at('Work/b.md')], ['Work/2026/a.md', 'Work/2026/a.md', 'Old/b.md'])
  // Beside it: a page knows as well where the others of the folder are.
  await change({ kind: 'renameFolder', folder: 'Old', name: 'Older' })
  await mkdir(join(library, 'Old'))
  await writeFile(join(library, 'Old/new.md'), '# New')
  assert.deepEqual([await at('Old/b.md'), await inList('Old/b.md'), await inList('Old/new.md')], ['Older/b.md', 'Older/b.md', 'Old/new.md'])
})

test('what 0.3.0 has put down of moves is understood', async () => {
  const { change, list, ok, library, ctx } = await pages()
  const path = (name: string): string => join(library, name)
  const at = async (name: string): Promise<string> => relative(library, (await ok('GET', `/locate?session=a&path=${encodeURIComponent(path(name))}`)).path!)
  for (const name of ['Done/a.md', 'Pro/b.md', 'Done/c.md']) {
    await mkdir(dirname(path(name)), { recursive: true })
    await writeFile(path(name), `# ${name}`)
  }
  const state = join(process.env.DSH_HOME!, 'state/dsh-plugin-agent-note/index.json')
  await mkdir(dirname(state), { recursive: true })
  // Each move as it was made, the first one first: into a folder that was renamed then, and out of it after that.
  const moved = [['a.md', 'Work/a.md'], ['Work', 'Done'], ['Done/b.md', 'Pro/b.md']].map(([from, to]) => ({ from: path(from!), to: path(to!) }))
  const old = { pinned: [], roots: [], opened: [], moved }
  await writeFile(state, JSON.stringify(old))
  const places = async (): Promise<string[]> => Promise.all(['a.md', 'Work/a.md', 'Work/b.md', 'Done/b.md', 'Work/c.md'].map(at))
  assert.deepEqual(await places(), ['Done/a.md', 'Done/a.md', 'Pro/b.md', 'Pro/b.md', 'Done/c.md'])
  assert.deepEqual((await new NoteLibrary(ctx).list()).moved, (await list()).moved)
  // From the next change on it has the new form, unless that version writes to it once more, which drops the mark.
  await change({ kind: 'move', path: path('Done/c.md'), folder: '' })
  assert.deepEqual(await places(), ['Done/a.md', 'Done/a.md', 'Pro/b.md', 'Pro/b.md', 'c.md'])
  const { form, ...now } = JSON.parse(await readFile(state, 'utf8')) as typeof old & { form: unknown }
  assert.ok(form)
  await rename(path('Done'), path('Later'))
  await writeFile(state, JSON.stringify({ ...now, moved: [...now.moved, { from: path('Done'), to: path('Later') }] }))
  assert.deepEqual(await places(), ['Later/a.md', 'Later/a.md', 'Pro/b.md', 'Pro/b.md', 'c.md'])
})

test('a note that is gone for good is not brought back, and neither is its folder', async () => {
  const { call, change, list, note, library } = await pages()
  await change({ kind: 'createFolder', name: 'Work' })
  const { path } = await change({ kind: 'trash', path: await note('Work/a.md', '# A') })
  await change({ kind: 'deleteFolder', folder: 'Work' })
  await change({ kind: 'purge', paths: [path!] })
  assert.notEqual((await call('POST', '/change', { kind: 'restore', path })).status, 200)
  assert.deepEqual((await list()).folders, [])
  await assert.rejects(stat(join(library, 'Work')))
})

test('a page is told where the library is, and by which path dsh has it', async () => {
  const { base, ctx } = await pages()
  const [home, link] = [join(base, 'elsewhere'), join(base, 'link')]
  await mkdir(home)
  await symlink(home, link)
  process.env.DSH_HOME = link
  const { library, libraryLink } = await new NoteLibrary(ctx).list()
  assert.deepEqual([library, libraryLink], [home, link].map(home => join(home, 'data/dsh-plugin-agent-note/notes')))
})

test('an address by a link to the library leads to a note that has left its folder', async () => {
  const { base, ctx, root } = await pages()
  await mkdir(join(base, 'elsewhere'))
  await symlink(join(base, 'elsewhere'), join(base, 'link'))
  process.env.DSH_HOME = join(base, 'link')
  const library = new NoteLibrary(ctx)
  const { libraryLink } = await library.list()
  await library.change({ kind: 'createFolder', name: 'Work' })
  await writeFile(join(library.root, 'Work/a.md'), '# A')
  const { path } = await library.change({ kind: 'move', path: join(library.root, 'Work/a.md'), folder: '' })
  await library.change({ kind: 'deleteFolder', folder: 'Work' })
  assert.equal(await library.whereIs(join(libraryLink, 'Work/a.md'), root), path)
})

test('where a note went is known after dsh was started again, and as soon as it is gone from where it was', async () => {
  const { change, list, note, library, ctx } = await pages()
  const paths = await Promise.all(Array.from({ length: 12 }, (_, index) => note(`${index}.md`, `# ${index}`)))
  await change({ kind: 'createFolder', name: 'Work' })
  let isDone = false
  const moved = Promise.all(paths.map(path => change({ kind: 'move', path, folder: 'Work' }))).then(() => { isDone = true })
  while (!isDone) {
    const { notes, moved } = await list()
    for (const path of paths) assert.ok([...notes.map(row => row.path), ...moved.map(({ from }) => from)].includes(path), path)
  }
  await moved
  const { moved: known } = await new NoteLibrary(ctx).list()
  assert.deepEqual(new Map(known.map(({ from, to }) => [from, to])), new Map(paths.map(path => [path, join(library, 'Work', basename(path))])))
})
