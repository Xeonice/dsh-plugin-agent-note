/** What the user has begun beside a note is kept, and goes along with the note. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { going, listOf, row } from '../../test-setup/lists.ts'
import type { Anchor } from '../../../md-editor/src/shared-with-plugins/both/passages.ts'
import { MINE, type NoteRow } from '../both/contract.ts'
import { begun, drafts, dropBegun, fieldOf, files, isBegun, keep, moveBegun, pictures, titleIn, unwritten, whereIn } from './begun.ts'
import { enclosed, quoteOf } from './note-to-agent/enclosed.ts'
import { BySubject, moveKeys } from '../../../quick-chat/src/shared-with-plugins/client/by-subject.ts'
import type { AddedFile, Picture } from '../../../quick-chat/src/shared-with-plugins/client/outgoing.ts'

const passage: Anchor = { exact: 'x', prefix: '', suffix: '', at: 0 }

test('text the user has begun to write is kept until nothing of it is left', () => {
  keep('a', 'half a sen')
  assert.equal(begun.get('a'), 'half a sen')
  keep('a', '')
  assert.equal(begun.has('a'), false)
  keep('b', 'what it said', 'what it said')
  assert.equal(begun.has('b'), false, 'nobody has changed it')
})

test('what the user has begun goes along with its note, and with the folder of it', () => {
  begun.clear()
  const [a, b, c] = ['/notes/Work/a.md', '/notes/Work/b.md', '/notes/Work 2/a.md']
  for (const name of [a, fieldOf(a, 'x', 'reply'), fieldOf(b, 'x'), c]) keep(name, name)
  drafts.set(a, {})
  const names = (): string[] => [...begun.keys()].map(name => name.replaceAll('\0', ' '))
  moveKeys(begun, going(a, '/notes/a.md'))
  moveKeys(drafts, going(a, '/notes/a.md'))
  assert.deepEqual(names(), ['/notes/Work/b.md x add', '/notes/Work 2/a.md', '/notes/a.md', '/notes/a.md x reply'])
  assert.deepEqual([...drafts.keys()], ['/notes/a.md'])
  moveKeys(begun, going('/notes/Work', '/notes/Done'))
  assert.deepEqual(names(), ['/notes/Work 2/a.md', '/notes/a.md', '/notes/a.md x reply', '/notes/Done/b.md x add'])
})

test('what goes with the next message is kept for each note, and goes along with it', () => {
  const [quote, other] = [quoteOf(passage), quoteOf(passage)]
  assert.notEqual(quote.id, other.id)
  enclosed.change('/notes/Work/a.md', { quotes: [quote] })
  enclosed.change('/notes/Work/a.md', { without: ['c1'] })
  assert.deepEqual(enclosed.of('/notes/Work/a.md'), { quotes: [quote], without: ['c1'] })
  enclosed.move(going('/notes/Work', '/notes/Done'))
  assert.deepEqual([enclosed.of('/notes/Work/a.md').quotes, enclosed.of('/notes/Done/a.md').quotes], [[], [quote]])
  enclosed.put('/notes/Done/a.md', undefined)
  // React takes another object for a change, and would draw for ever.
  assert.equal(enclosed.of('/notes/Done/a.md'), enclosed.of('/never.md'))
})

test('of what goes with a message, only what was added after that is left', () => {
  const [sent, later] = [quoteOf({ exact: 'one', prefix: '', suffix: '', at: 0 }), quoteOf({ exact: 'two', prefix: '', suffix: '', at: 5 })]
  const picture = (id: string): Picture => ({ id, name: `${id}.png`, mediaType: 'image/png', data: '' })
  enclosed.put('/a.md', { quotes: [sent], without: ['c'] })
  pictures.add('/a.md', [picture('p')])
  const [asked, added] = [enclosed.of('/a.md').quotes, pictures.of('/a.md')]
  // Its passage is found again while the message is on its way, which makes another object of it.
  enclosed.change('/a.md', { quotes: [{ ...sent }, later] })
  pictures.add('/a.md', [picture('q')])
  enclosed.sent('/a.md', asked)
  pictures.takeOut('/a.md', added)
  assert.deepEqual([enclosed.of('/a.md'), pictures.of('/a.md')], [{ quotes: [later], without: [] }, [picture('q')]])
  enclosed.sent('/a.md', enclosed.of('/a.md').quotes)
  pictures.takeOut('/a.md', pictures.of('/a.md'))
  assert.deepEqual([enclosed.getSnapshot().size, pictures.getSnapshot().size], [0, 0])
})

test('what the user has begun is found again wherever its note went, and forgotten with it', () => {
  const row = (path: string): NoteRow => ({ path, shelf: MINE, folder: '', title: '', snippet: '', updatedAt: 0, pinned: false })
  const moved = [{ from: '/lib/Work/left.md', to: '/lib/left.md' }, { from: '/lib/a.md', to: '/lib/Done/a.md' }, { from: '/lib/Work', to: '/lib/Done' }]
  assert.deepEqual(['/lib/a.md', '/lib/Work/x.md', '/lib/Work/left.md', '/lib/b.md'].map(path => whereIn({ moved }, path)), ['/lib/Done/a.md', '/lib/Done/x.md', '/lib/left.md', '/lib/b.md'])

  keep('/lib/a.md', 'say')
  keep(fieldOf('/lib/a.md', 'c1', 'reply'), 'yes')
  drafts.set('/lib/a.md', {})
  const picture: Picture = { id: 'p', name: 'p.png', mediaType: 'image/png', data: '' }
  const table: AddedFile = { id: 't', name: 't.csv', file: new Blob(['t']) }
  pictures.add('/lib/a.md', [picture])
  files.add('/lib/a.md', [table])
  moveBegun(path => whereIn({ moved }, path))
  assert.deepEqual([isBegun('/lib/a.md'), isBegun('/lib/Done/a.md'), begun.get('/lib/Done/a.md'), drafts.has('/lib/Done/a.md')], [false, true, 'say', true])
  assert.deepEqual([pictures, files].map(store => [store.of('/lib/a.md'), store.of('/lib/Done/a.md')]), [[[], [picture]], [[], [table]]])
  unwritten.put('/lib/Done/a.md', row('/lib/Done/a.md'))
  dropBegun('/lib/Done/a.md')
  assert.deepEqual([isBegun('/lib/Done/a.md'), drafts.has('/lib/Done/a.md'), unwritten.getSnapshot().size], [false, false, 0])
  // Also when there is nothing else beside it.
  for (const add of [() => { pictures.add('/lib/b.md', [picture]) }, () => { files.add('/lib/b.md', [table]) }]) {
    add()
    moveBegun(going('/lib/b.md', '/lib/new.md'))
    assert.deepEqual([isBegun('/lib/b.md'), isBegun('/lib/new.md')], [false, true])
    dropBegun('/lib/new.md')
    assert.equal(isBegun('/lib/new.md'), false)
  }
})

test('what is begun beside a note is not written over by what comes there with another one', () => {
  const [from, to] = ['/lib/Work/a.md', '/lib/a.md']
  const passages = [{ ...passage, exact: 'gone' }, { ...passage, exact: 'come' }]
  const state = (path: string): unknown[] => [begun.get(path), begun.get(fieldOf(path, 'c1', 'reply')), drafts.get(path)?.passage?.exact, enclosed.of(path).quotes.length]
  // The note that was there is gone, and the user has not decided about these words yet.
  keep(to, 'about the one that is gone')
  drafts.set(to, { passage: passages[0]! })
  keep(from, 'about the one that comes')
  keep(fieldOf(from, 'c1', 'reply'), 'yes')
  drafts.set(from, { passage: passages[1]! })
  enclosed.change(from, { quotes: [quoteOf(passage)] })
  const placeOf = going(from, to)
  moveBegun(placeOf)
  assert.deepEqual([state(to), state(from)], [['about the one that is gone', undefined, 'gone', 0], ['about the one that comes', 'yes', 'come', 1]])
  // It is not about its text alone.
  keep(to, '')
  moveBegun(placeOf)
  assert.deepEqual([state(to), state(from)], [[undefined, undefined, 'gone', 0], ['about the one that comes', 'yes', 'come', 1]])
  dropBegun(to)
  moveBegun(placeOf)
  assert.deepEqual([state(to), state(from)], [['about the one that comes', 'yes', 'come', 1], [undefined, undefined, undefined, 0]])
  dropBegun(to)
})

test('a new note without text goes along with its folder', () => {
  const row = (path: string, folder: string): NoteRow => ({ path, shelf: MINE, folder, title: '', snippet: '', updatedAt: 0, pinned: false })
  for (const each of [row('/lib/1.md', ''), row('/lib/Work/2.md', 'Work'), row('/lib/Work/Plans/3.md', 'Work/Plans')]) unwritten.put(each.path, each)
  moveBegun(going('/lib/Work', '/lib/Done'))
  moveBegun(going('/lib/Done/Plans', '/lib/Done/Ideas'))
  assert.deepEqual([...unwritten.getSnapshot()].map(([path, row]) => [path, row.path, row.folder]), [
    ['/lib/1.md', '/lib/1.md', ''], ['/lib/Done/2.md', '/lib/Done/2.md', 'Done'], ['/lib/Done/Ideas/3.md', '/lib/Done/Ideas/3.md', 'Done/Ideas'],
  ])
  for (const path of [...unwritten.getSnapshot().keys()]) unwritten.put(path, undefined)
})

test('what is kept by note is there after a reload or a new start when it has a name, and nothing breaks without', () => {
  const [tab, all] = [new Map<string, string>([['broken', '{"a":1}'], ['cut', '[["a",']]), new Map<string, string>()]
  for (const [name, stored] of [['sessionStorage', tab], ['localStorage', all]] as const) {
    Object.defineProperty(globalThis, name, { configurable: true, value: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => { stored.set(key, value) } } })
  }
  const own = (key: string) => ({ key, read: (value: unknown) => Array.isArray(value) ? value as string[] : undefined })
  const kept = new BySubject<string[]>(own('kept'))
  kept.put('/lib/Work/a.md', ['s'])
  kept.move(going('/lib/Work', '/lib/Done'))
  assert.deepEqual([...new BySubject<string[]>(own('kept')).getSnapshot()], [['/lib/Done/a.md', ['s']]])
  // The user has quit dsh.
  tab.delete('kept')
  assert.deepEqual([...new BySubject<string[]>(own('kept')).getSnapshot()], [['/lib/Done/a.md', ['s']]])
  kept.put('/lib/Done/a.md', undefined)
  for (const key of ['kept', 'broken', 'cut', undefined]) assert.equal(new BySubject(key === undefined ? key : own(key)).getSnapshot().size, 0)
  for (const name of ['sessionStorage', 'localStorage']) Reflect.deleteProperty(globalThis, name)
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
