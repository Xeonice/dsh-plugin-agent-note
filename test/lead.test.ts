/** What a note tab shows while its address stays the same: it goes with its note, and takes along what the user has begun. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { OpenDocuments } from '../packages/md-editor/src/client/document.ts'
import { begun, drafts, dropBegun, keep, movedTo, titleIn, whereIn, type PlaceOf } from '../src/client/begun.ts'
import { Lead, leadOf } from '../src/client/lead.ts'
import { takeAlong } from '../src/client/moves.ts'
import { MINE, type Moved, type NoteList, type NoteRow } from '../src/shared.ts'

const row = (path: string, title = ''): NoteRow => ({ path, shelf: MINE, folder: '', title, snippet: '', updatedAt: 0, pinned: false })
const listOf = (library: string, moved: readonly Moved[], ...notes: NoteRow[]): NoteList => ({ library, libraryLink: library, folders: [], workspaces: [], notes, moved })
const opened = { address: 'link', revision: 1 }
const clean = (): boolean => false
const going = (from: string, to: string): PlaceOf => path => movedTo(path, from, to)

test('a tab stays with the note it shows until the user opens its address again', () => {
  const lead = new Lead()
  assert.deepEqual([lead.pathOf('link'), lead.startOf(opened, '/w/plan.md')], [undefined, '/w/plan.md'])
  lead.goOn(opened, '/w/plan.md', '/lib/plan.md', clean)
  // An agent has written another one where that was.
  assert.deepEqual([lead.pathOf('link'), lead.startOf(opened, '/w/plan.md')], ['/lib/plan.md', '/lib/plan.md'])
  // Until it is known what is there now, the tab goes on showing what it has.
  const again = { ...opened, revision: 2 }
  assert.deepEqual([lead.pathOf('link'), lead.startOf(again, '/w/plan.md')], ['/lib/plan.md', '/w/plan.md'])
  lead.goOn(again, '/w/plan.md', '/w/plan.md', clean)
  assert.equal(lead.startOf(again, '/w/plan.md'), '/w/plan.md')
  // The same tab with something else in it.
  assert.deepEqual([lead.pathOf('other'), lead.startOf({ address: 'other', revision: 2 }, '/lib/b.md')], [undefined, '/lib/b.md'])
})

test('each tab has its own way, for as long as it is open', () => {
  const [one, other] = [new AbortController(), new AbortController()]
  leadOf(one.signal).goOn(opened, '/lib/a.md', '/lib/b.md', clean)
  assert.deepEqual([leadOf(one.signal).pathOf('link'), leadOf(other.signal).pathOf('link')], ['/lib/b.md', undefined])
})

test('a deleted note is shown where it is now, unless the user has typed something that is not saved', () => {
  const [from, trashed] = ['/lib/a.md', '/lib/.trash/a.md']
  const shown = (path: string, isDirty: (path: string) => boolean): string | undefined => {
    const lead = new Lead()
    lead.goOn(opened, from, path, clean)
    lead.goOn(opened, path, trashed, isDirty)
    return lead.pathOf('link')
  }
  assert.equal(shown(from, clean), trashed)
  assert.equal(shown(from, path => path === from), from)
  // The address may be from before the note was moved. What counts is where it was shown.
  assert.equal(shown('/lib/Work/a.md', path => path === '/lib/Work/a.md'), '/lib/Work/a.md')
  // Right after the user has come back to a note that another view has open.
  const lead = new Lead()
  lead.goOn(opened, from, trashed, path => path === from)
  assert.equal(lead.pathOf('link'), from)
  // It can be put back, and typing is no reason to stay then.
  lead.goOn(opened, trashed, '/lib/Work/a.md', () => true)
  assert.equal(lead.pathOf('link'), '/lib/Work/a.md')
})

test('what is typed and begun goes along with a note, but typing not to the trash', async () => {
  const files = new Map([['/lib/a.md', '# A'], ['/lib/b.md', '# B']])
  const documents = new OpenDocuments(path => ({
    read: async () => files.has(path) ? { text: files.get(path)!, version: files.get(path)! } : undefined,
    write: async (text) => { files.set(path, text); return text },
  }))
  // What the conversations are about.
  let about = ['/lib/a.md', '/lib/b.md']
  const talk = { move: (placeOf: PlaceOf) => { about = about.map(placeOf) } }
  const [a, b] = ['/lib/a.md', '/lib/b.md'].map(path => documents.retain(path)) as [ReturnType<OpenDocuments['retain']>, ReturnType<OpenDocuments['retain']>]
  await new Promise(resolve => setTimeout(resolve))
  a.edit('# A typed')
  b.edit('# B typed')
  keep('/lib/a.md', 'say')
  drafts.set('/lib/a.md', {})
  keep('/lib/b.md', 'say b')

  files.delete('/lib/a.md')
  files.set('/lib/Work/a.md', '# A')
  takeAlong(going('/lib/a.md', '/lib/Work/a.md'), { documents, talk })
  assert.deepEqual([documents.at('/lib/a.md'), documents.at('/lib/Work/a.md')], [undefined, a])
  assert.deepEqual([begun.get('/lib/Work/a.md'), drafts.has('/lib/Work/a.md'), drafts.has('/lib/a.md')], ['say', true, false])
  // Once more, as the list still says so.
  takeAlong(going('/lib/a.md', '/lib/Work/a.md'), { documents, talk })
  assert.equal(documents.at('/lib/Work/a.md'), a)
  takeAlong(going('/lib/b.md', '/lib/.trash/b.md'), { documents, talk })
  // What is begun beside it stays with what is typed, as the user can keep that where it is.
  assert.deepEqual([documents.at('/lib/b.md'), documents.at('/lib/.trash/b.md'), begun.get('/lib/b.md')], [b, undefined, 'say b'])
  assert.deepEqual(about, ['/lib/Work/a.md', '/lib/b.md'])
  // Without conversations there is nothing to take along of them.
  takeAlong(going('/lib/c.md', '/lib/d.md'), { documents, talk: undefined })
  dropBegun('/lib/Work/a.md')
  await documents.flush('/lib/Work/a.md')
  await documents.flush('/lib/b.md')
  assert.deepEqual([...files], [['/lib/b.md', '# B typed'], ['/lib/Work/a.md', '# A typed']])
  // There is nothing typed in it any more, so all of it goes.
  takeAlong(going('/lib/b.md', '/lib/.trash/b.md'), { documents, talk })
  assert.deepEqual([begun.get('/lib/b.md'), begun.get('/lib/.trash/b.md'), about[1]], [undefined, 'say b', '/lib/.trash/b.md'])
  dropBegun('/lib/.trash/b.md')
})

test('what is typed into a deleted note stays where it is, whatever becomes of the folder', async () => {
  const [path, trashed] = ['/lib/Work/a.md', '/lib/.trash/Work/a.md']
  let file: string | undefined = '# A'
  const documents = new OpenDocuments(() => ({ read: async () => file === undefined ? undefined : { text: file, version: file }, write: async () => undefined }))
  let about = path
  const talk = { move: (placeOf: PlaceOf) => { about = placeOf(about) } }
  const document = documents.retain(path)
  await new Promise(resolve => setTimeout(resolve))
  document.edit('# A typed')
  keep(path, 'say')
  drafts.set(path, {})
  file = undefined
  await assert.rejects(document.flush())
  assert.equal(document.getSnapshot().save, 'conflict')
  // An agent has deleted it, and after that its folder gets another name, with other notes in it. The page may have seen
  // that in between, or not.
  const deleted: Moved = { from: path, to: trashed }
  const lists = [[deleted], [deleted, { from: '/lib/Work', to: '/lib/Done' }]].map(moved => listOf('/lib', moved, row('/lib/Done/b.md')))
  for (const seen of [lists, lists.slice(1)]) for (const list of seen) {
    takeAlong(path => whereIn(list, path), { documents, talk })
    assert.deepEqual([documents.at(path), begun.get(path), drafts.has(path), about], [document, 'say', true, path])
    assert.deepEqual([begun.size, drafts.size], [1, 1])
  }
  // The user does without it.
  document.takeTheirs()
  assert.equal(document.dirty, false)
  takeAlong(path => whereIn(lists[1]!, path), { documents, talk })
  assert.deepEqual([begun.get(path), begun.get(trashed), drafts.has(trashed), about], [undefined, 'say', true, trashed])
  dropBegun(trashed)
})

test('a note is found by a path from before it was moved, and by the one its address has', () => {
  const list = listOf('/lib', [{ from: '/lib/a.md', to: '/lib/Done/a.md' }, { from: '/lib/Work', to: '/lib/Done' }], row('/lib/Done/a.md', 'A'), row('/lib/b.md', 'B'))
  assert.deepEqual(['/lib/a.md', '/lib/Work/a.md', '/lib/b.md', '/lib/never.md'].map(path => whereIn(list, path)), ['/lib/Done/a.md', '/lib/Done/a.md', '/lib/b.md', '/lib/never.md'])
  assert.deepEqual(['/lib/a.md', '/lib/b.md', '/lib/never.md', undefined].map(path => titleIn(path)({ list })), ['A', 'B', undefined, undefined])
  assert.equal(titleIn('/lib/a.md')({}), undefined)
  // The library can be a link, and on Windows an address has slashes that paths have not.
  assert.equal(titleIn('/home/notes/a.md')({ list: { ...list, libraryLink: '/home/notes' } }), 'A')
  const windows = listOf('C:\\notes', [{ from: 'C:\\notes\\a.md', to: 'C:\\notes\\Work\\a.md' }], row('C:\\notes\\Work\\a.md', 'A'))
  assert.equal(titleIn('C:/notes/a.md')({ list: windows }), 'A')
  // On the others, a name can have one.
  assert.equal(titleIn('/lib/a\\b.md')({ list: listOf('/lib', [], row('/lib/a\\b.md', 'A b')) }), 'A b')
})
