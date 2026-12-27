/** What goes along with a note that is moved, and what does not. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { going, listOf, row } from '../../test-setup/lists.ts'
import { OpenDocuments } from '../../../md-editor/src/client/open-file/document.ts'
import type { Moved } from '../both/contract.ts'
import { begun, drafts, dropBegun, keep, whereIn } from './begun.ts'
import { takeAlong } from './moves.ts'
import type { PlaceOf } from '../../../quick-chat/src/shared-with-plugins/client/by-subject.ts'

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
