/** What goes with a message about a note, and what is left of that once a conversation has it. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Anchor } from '../../../../md-editor/src/shared-with-plugins/both/passages.ts'
import type { Thread } from '../../both/contract.ts'
import { deliver } from '../../../../quick-chat/src/client/sending/deliver.ts'
import { enSending, type SendingTranslate } from '../../../../quick-chat/src/client/sending/words.ts'
import { enTalk, type TalkTranslate } from '../talk-locales.ts'
import { enclosed, quoteOf } from './enclosed.ts'
import { askersOf, packNote, subjectOf, type NoteUnderBox } from './subject.ts'

const t: TalkTranslate = (key, params = {}) => enTalk[key].replace(/\{(\w+)\}/g, (_, name: string) => String(params[name]))
const sending: SendingTranslate = (key, params = {}) => enSending[key].replace(/\{(\w+)\}/g, (_, name: string) => String(params[name]))
const passage = (exact: string): Anchor => ({ exact, prefix: '', suffix: '', at: 0 })
const thread = (id: string): Thread => ({ id, messages: [{ by: 'user', at: 1, text: `say ${id}` }] })
const noteAt = (path: string, more: Partial<NoteUnderBox> = {}): NoteUnderBox => ({
  path, title: 'Plan', threads: [], all: [], session: undefined, prepare: async () => {}, putDown: async () => {}, onSession: undefined, onComment: () => {}, onPoint: () => {},
  icons: { comments: 'c', quote: 'q' }, ...enclosed.of(path), ...more,
})

test('a note gives the box its comments and the passages, and only comments can go without a word', () => {
  enclosed.put('/a.md', { quotes: [quoteOf(passage('one  line'))], without: ['b'] })
  const { enclosures } = subjectOf(noteAt('/a.md', { threads: [thread('a'), thread('b'), thread('c')] }), t)
  assert.deepEqual(enclosures.map(({ kind, label, isEnough }) => [kind?.all('2'), label, isEnough]), [['Selected: 2', 'one line', false], ['Comments: 2', 'say a', true], ['Comments: 2', 'say c', true]])
  // One by one, or all of them at once.
  enclosures[1]!.onDrop()
  assert.deepEqual(enclosed.of('/a.md').without, ['b', 'a'])
  enclosures[2]!.onDrop()
  assert.deepEqual(enclosed.of('/a.md').without, ['b', 'a', 'c'])
  enclosures[0]!.onDrop()
  assert.deepEqual(enclosed.of('/a.md').quotes, [])
  enclosed.put('/a.md', undefined)
})

test('a note tells the box where it belongs, and which conversations are about it', () => {
  const asked: Thread = { id: 'q', messages: [{ by: 'agent', at: 1, text: '?', session: 'asks', outcome: 'question' }], sent: { session: 'asks', messages: 1 } }
  const onSession = (): void => {}
  // Of its comments, the box is told only those that can go with the message. One that waits for the user is not among them.
  const { id, root, last, askers, onSession: kept } = subjectOf(noteAt('/work/.dsh/notes/a.md', { session: 's', threads: [thread('a')], all: [thread('a'), asked], onSession }), t)
  assert.deepEqual([id, root, last, askers, kept], ['/work/.dsh/notes/a.md', '/work', 's', ['asks'], onSession])
  assert.deepEqual([subjectOf(noteAt('/a.md'), t)].map(({ root, last, askers, onSession }) => [root, last, askers, onSession]), [[undefined, undefined, [], undefined]])
})

test('a new conversation is called after what goes there', async () => {
  const nameOf = async (more: Partial<NoteUnderBox>, text: string): Promise<string> => (await subjectOf(noteAt('/a.md', more), t).pack(text, () => '/a.md')).name
  const threads = [thread('a')]
  assert.deepEqual([await nameOf({ threads }, 'Do it'), await nameOf({ threads, title: '' }, ''), await nameOf({}, 'Do it\nnow'), await nameOf({}, ''), await nameOf({ title: '' }, '')],
    ['Comments: Plan', 'Comments: Untitled note', 'Do it', 'About "Plan"', 'About "Untitled note"'])
})

test('passages go as saving has left them, and comments as they were above the field', async () => {
  const [quote, later] = [quoteOf(passage('old')), quoteOf(passage('later'))]
  enclosed.put('/a.md', { quotes: [quote], without: ['b'] })
  // It is saved, and has gone elsewhere, before the message is written.
  const prepare = async (): Promise<void> => { enclosed.put('/b.md', { quotes: [{ ...quote, passage: passage('new') }], without: ['a', 'b'] }) }
  const down: unknown[] = []
  const putDown: NoteUnderBox['putDown'] = async (session, threads, where) => { down.push(session, threads, where(), enclosed.of('/b.md').quotes) }
  const { text, name, onSent } = await subjectOf(noteAt('/a.md', { threads: [thread('a'), thread('b')], prepare, putDown }), t).pack('Do it', () => '/b.md')
  assert.ok(['@/b.md', 'say a', '> new', 'Do it'].every(part => text.includes(part)) && !text.includes('say b') && !text.includes('old'), text)
  assert.equal(name, 'Comments: Plan')
  enclosed.change('/b.md', { quotes: [...enclosed.of('/b.md').quotes, later] })
  void onSent!('s')
  // At once, as the page would draw a part of it otherwise.
  assert.deepEqual(enclosed.of('/b.md'), { quotes: [later], without: [] })
  assert.deepEqual(down, ['s', [{ id: 'a', at: 1, index: 0 }], '/b.md', [later]])
  for (const path of ['/a.md', '/b.md']) enclosed.put(path, undefined)
})

test('a message with comments alone leaves the passages, and brings back what was left out', async () => {
  const quote = quoteOf(passage('x'))
  enclosed.put('/a.md', { quotes: [quote], without: ['a'] })
  const note = noteAt('/a.md', { threads: [thread('a')] })
  await deliver({ begin: id => ({ id }), send: async () => 's', finish: () => {} }, '/a.md', { session: 's' }, where => packNote(note, { threads: note.threads, hasQuotes: false, text: '' }, where, t), sending)
  assert.deepEqual(enclosed.of('/a.md'), { quotes: [quote], without: [] })
  enclosed.put('/a.md', undefined)
})

test('an answer goes to the conversation that has asked, before others that have', () => {
  const asked = (id: string, session: string, at: number, reply?: string, resolved?: true): Thread => ({
    id, messages: [{ by: 'agent', at, text: '?', session, outcome: 'question' }, ...reply === undefined ? [] : [{ by: 'user' as const, at: at + 1, text: reply }]], sent: { session, messages: 1 }, ...resolved && { resolved },
  })
  const said = (id: string, session?: string): Thread => ({ id, messages: [{ by: 'user', at: 9, text: 'x' }], ...session !== undefined && { sent: { session, messages: 1 } } })
  assert.deepEqual(askersOf([asked('1', 'old', 1), asked('2', 'new', 5)]), ['new', 'old'])
  assert.deepEqual(askersOf([asked('1', 'old', 1, 'yes'), asked('2', 'new', 5), asked('3', 'old', 7)]), ['old', 'new'])
  // What the user has begun by themselves says nothing about where the next message goes, and what they have closed waits for nothing.
  assert.deepEqual(askersOf([said('1', 's'), said('2'), asked('3', 'a', 1, 'yes', true)]), ['a'])
})
