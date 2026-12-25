/** What the column beside a note lists, and that a late answer of the Host does not undo what the user has just done. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TextChange } from '../packages/md-editor/src/client/editor/changes.ts'
import type { PlacedComment } from '../packages/md-editor/src/client/editor/comments.ts'
import type { Anchor } from '../packages/md-editor/src/client/editor/passages.ts'
import type { Picture } from '../src/client/picture.ts'
import { ByNote, begun, drafts, dropBegun, enclosed, fieldOf, isBegun, keep, movedTo, moveBegun, moveKeys, quoteOf, unwritten, whereIn, type PlaceOf } from '../src/client/begun.ts'
import { changesFor, listed } from '../packages/md-comments/src/client/placed.ts'
import { NoteMargin } from '../src/client/margin.ts'
import { MINE, type MarginChange, type MarginNow, type Message, type NoteRow, type Thread } from '../src/shared.ts'

const going = (from: string, to: string): PlaceOf => path => movedTo(path, from, to)
const passage: Anchor = { exact: 'x', prefix: '', suffix: '', at: 0 }
const user: Message = { by: 'user', at: 0, text: 'a comment' }
const thread = (id: string, more: Partial<Thread> = {}): Thread => ({ id, passage, messages: [user], ...more })
const answered = (id: string, outcome: NonNullable<Message['outcome']>, more: Partial<Thread> = {}): Thread =>
  thread(id, { messages: [user, { by: 'agent', at: 1, text: 'an answer', session: 's', outcome }], ...more })
const found = (id: string, from: number): PlacedComment => ({ id, state: 'found', from, to: from + 5 })

test('comments are listed as the text goes, after what waits for the user, and before what lost its text', () => {
  const threads = [
    thread('last'), thread('gone'), answered('decide', 'question'), answered('done', 'changed'), thread('first'),
    { id: 'whole', messages: [user] }, thread('closed', { resolved: true }),
  ]
  const places = [found('last', 90), { id: 'gone', state: 'lost' } as const, found('decide', 70), found('done', 50), found('first', 1), found('closed', 3)]
  const list = listed(threads, places)
  assert.deepEqual(list.map(({ thread }) => thread.id), ['decide', 'whole', 'first', 'done', 'last', 'gone'])
  assert.deepEqual(list.filter(({ isLost }) => isLost).map(({ thread }) => thread.id), ['gone'])
  assert.deepEqual(list[0], { thread: threads[2], from: 70, to: 75, isLost: false })
})

test('a question about text that is gone still comes first', () => {
  const list = listed([thread('first'), answered('decide', 'question')], [found('first', 1), { id: 'decide', state: 'unsure' }])
  assert.deepEqual(list.map(({ thread, isLost }) => [thread.id, isLost]), [['decide', true], ['first', false]])
})

test('a margin is still there while the page asks for it at the place its note has gone to', async () => {
  const { asked, api } = host()
  const margin = new NoteMargin(api, 'Work/a.md', { threads: [thread('a')], session: 's' })
  void margin.refresh()
  assert.deepEqual([ids(margin), margin.getSnapshot()?.session], [['a'], 's'])
  asked[0]!.answer({ threads: [thread('b')] })
  await settled()
  assert.deepEqual(ids(margin), ['b'])
})

test('nothing is called lost before there is an editor to look for it in', () => {
  assert.deepEqual(listed([thread('a')], []).map(({ isLost }) => isLost), [false])
})

test('a comment offers to take back the changes in its text, and those right beside it, but no others', () => {
  const change = (id: string, from: number, to: number): TextChange => ({ id, from, to, removed: '', added: '' })
  const changes = [change('before', 0, 9), change('touching', 5, 10), change('removed', 12, 12), change('across', 14, 30), change('after', 16, 20)]
  assert.deepEqual(changesFor({ from: 10, to: 15 }, { changes }).map(({ id }) => id), ['touching', 'removed', 'across'])
  assert.deepEqual(changesFor({}, { changes }), [])
})

test('text the user has begun to write is kept until nothing of it is left', () => {
  keep('a', 'half a sen')
  assert.equal(begun.get('a'), 'half a sen')
  keep('a', '')
  assert.equal(begun.has('a'), false)
  keep('b', 'what it said', 'what it said')
  assert.equal(begun.has('b'), false, 'nobody has changed it')
})

/** A Host whose answers come when the test says so. */
function host() {
  type Answer = MarginNow & { id?: string }
  const asked: { what: string; answer: (margin: Answer) => void; fail: () => void }[] = []
  const ask = (what: string) => new Promise<Answer>((resolve, reject) => { asked.push({ what, answer: resolve, fail: () => { reject(new Error('offline')) } }) })
  return { asked, api: { margin: () => ask('read'), changeMargin: (_path: string, { kind }: MarginChange) => ask(kind) } }
}

const settled = (): Promise<void> => new Promise((resolve) => { setImmediate(resolve) })
const ids = (margin: NoteMargin): string[] | undefined => margin.getSnapshot()?.threads.map(({ id }) => id)

test('an answer that was asked for before a change does not undo what the change has shown', async () => {
  const { asked, api } = host()
  const margin = new NoteMargin(api, 'a.md')
  void margin.refresh()
  const added = margin.change({ kind: 'add', text: 'new' })
  asked[1]!.answer({ id: 'n', threads: [thread('n')] })
  assert.equal(await added, 'n')
  asked[0]!.answer({ threads: [] })
  await settled()
  assert.deepEqual(ids(margin), ['n'])
})

test('of two answers the one asked for last counts, in whichever order they come', async () => {
  const { asked, api } = host()
  const margin = new NoteMargin(api, 'a.md')
  void margin.refresh()
  void margin.refresh()
  asked[1]!.answer({ threads: [thread('new')] })
  await settled()
  asked[0]!.answer({ threads: [thread('old')] })
  await settled()
  assert.deepEqual(ids(margin), ['new'])
})

test('a change that fails says so, and the page asks what there is now', async () => {
  const { asked, api } = host()
  const margin = new NoteMargin(api, 'a.md')
  const change = margin.change({ kind: 'delete', id: 'a' })
  asked[0]!.fail()
  await assert.rejects(change, /offline/)
  assert.equal(asked[1]!.what, 'read')
  asked[1]!.answer({ threads: [thread('a')] })
  await settled()
  assert.deepEqual(ids(margin), ['a'])
  void margin.refresh()
  asked[2]!.fail()
  await settled()
  assert.deepEqual(ids(margin), ['a'], 'reading again and failing leaves what is there')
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
  assert.deepEqual(enclosed.of('/notes/Work/a.md'), { quotes: [quote], pictures: [], without: ['c1'] })
  enclosed.move(going('/notes/Work', '/notes/Done'))
  assert.deepEqual([enclosed.of('/notes/Work/a.md').quotes, enclosed.of('/notes/Done/a.md').quotes], [[], [quote]])
  enclosed.put('/notes/Done/a.md', undefined)
  // React takes another object for a change, and would draw for ever.
  assert.equal(enclosed.of('/notes/Done/a.md'), enclosed.of('/never.md'))
})

test('of what goes with a message, only what was added after that is left', () => {
  const [sent, later] = [quoteOf({ exact: 'one', prefix: '', suffix: '', at: 0 }), quoteOf({ exact: 'two', prefix: '', suffix: '', at: 5 })]
  const picture = (id: string): Picture => ({ id, name: `${id}.png`, mediaType: 'image/png', data: '' })
  enclosed.put('/a.md', { quotes: [sent], pictures: [picture('p')], without: ['c'] })
  const message = enclosed.of('/a.md')
  // Its passage is found again while the message is on its way, which makes another object of it.
  enclosed.change('/a.md', { quotes: [{ ...sent }, later], pictures: [...message.pictures, picture('q')] })
  enclosed.sent('/a.md', message)
  assert.deepEqual(enclosed.of('/a.md'), { quotes: [later], pictures: [picture('q')], without: [] })
  enclosed.sent('/a.md', enclosed.of('/a.md'))
  assert.equal(enclosed.getSnapshot().size, 0)
})

test('what the user has begun is found again wherever its note went, and forgotten with it', () => {
  const row = (path: string): NoteRow => ({ path, shelf: MINE, folder: '', title: '', snippet: '', updatedAt: 0, pinned: false })
  const moved = [{ from: '/lib/Work/left.md', to: '/lib/left.md' }, { from: '/lib/a.md', to: '/lib/Done/a.md' }, { from: '/lib/Work', to: '/lib/Done' }]
  assert.deepEqual(['/lib/a.md', '/lib/Work/x.md', '/lib/Work/left.md', '/lib/b.md'].map(path => whereIn({ moved }, path)), ['/lib/Done/a.md', '/lib/Done/x.md', '/lib/left.md', '/lib/b.md'])

  keep('/lib/a.md', 'say')
  keep(fieldOf('/lib/a.md', 'c1', 'reply'), 'yes')
  drafts.set('/lib/a.md', {})
  moveBegun(path => whereIn({ moved }, path))
  assert.deepEqual([isBegun('/lib/a.md'), isBegun('/lib/Done/a.md'), begun.get('/lib/Done/a.md'), drafts.has('/lib/Done/a.md')], [false, true, 'say', true])
  unwritten.put('/lib/Done/a.md', row('/lib/Done/a.md'))
  dropBegun('/lib/Done/a.md')
  assert.deepEqual([isBegun('/lib/Done/a.md'), drafts.has('/lib/Done/a.md'), unwritten.getSnapshot().size], [false, false, 0])
  enclosed.change('/lib/new.md', { pictures: [{ id: 'p', name: 'p.png', mediaType: 'image/png', data: '' }] })
  assert.equal(isBegun('/lib/new.md'), true)
  dropBegun('/lib/new.md')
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

test('what is kept by note is there after a reload when it has a name, and nothing breaks without', () => {
  const stored = new Map<string, string>([['broken', '{"a":1}'], ['cut', '[["a",']])
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => { stored.set(key, value) } } })
  const kept = new ByNote<string[]>('kept')
  kept.put('/lib/Work/a.md', ['s'])
  kept.move(going('/lib/Work', '/lib/Done'))
  assert.deepEqual([...new ByNote<string[]>('kept').getSnapshot()], [['/lib/Done/a.md', ['s']]])
  kept.put('/lib/Done/a.md', undefined)
  for (const key of ['kept', 'broken', 'cut', undefined]) assert.equal(new ByNote(key).getSnapshot().size, 0)
  Reflect.deleteProperty(globalThis, 'sessionStorage')
})
