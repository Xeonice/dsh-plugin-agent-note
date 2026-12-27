/** What the message box says an agent is doing, or has said last. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { linesOf } from '../../../../md-comments/src/shared-with-plugins/both/lines.ts'
import { lastWords, type LastWords, type Reading } from './last-words.ts'

type Chat = Parameters<typeof lastWords>[0]
const user = { kind: 'user' }
const said = (text: string, more: object = {}): object => ({ kind: 'assistant', blocks: [{ kind: 'reasoning', text: 'hm' }, { kind: 'text', text }], ...more })
const call = (name: string, subCalls: object[] = []): { name: string; subCalls: object[] } => ({ name, subCalls })
const result = (name: string, subCalls: object[] = []): object => ({ kind: 'tool-result', ...call(name, subCalls) })
/** Says something about the calls of one plugin only. */
const reading: Reading = { plain: markdown => linesOf(markdown).join(' '), doing: ({ name }) => name.startsWith('note_') ? name : undefined }
/** @param end - how the last turn has ended, if it has. */
const words = (nodes: object[], isRunning = false, { partial, running = [], end }: { partial?: string; running?: object[]; end?: string } = {}): LastWords => lastWords({
  legacy: { nodes, partial: partial === undefined ? null : said(partial), runningCalls: running },
  // Older turns are read later, and come behind the last one in the map.
  timeline: { turnOrder: [1, 2], turns: new Map([[2, end === undefined ? {} : { end: { data: { reason: { kind: end } } } }], [1, { end: { data: { reason: { kind: 'aborted' } } } }]]) },
} as unknown as Chat, isRunning, reading)
/** What is said of a call instead of a text. */
const doing = (...given: Parameters<typeof words>): string | undefined => words(...given).doing

test('of a conversation, the last answer is shown, as text and without marks', () => {
  assert.deepEqual(words([user, said('Old'), user, said('Looking.'), result('read'), said('## Done\n\n**Two** things:\n\n- `a`\n- b')]), { text: 'Done Two things: a b' })
  assert.deepEqual(words([user, said('Looking.'), said('')]), { text: 'Looking.' })
  const long = words([user, said(`${'字'.repeat(399)}🙂🙂`)]).text
  assert.ok(long.isWellFormed() && long.length === 400 && long.endsWith('…'))
})

test('the answer to an earlier message is not shown as one to the last', () => {
  assert.deepEqual(words([user, said('Old'), user], true), { text: '' })
  assert.deepEqual(words([user, said('Old'), { kind: 'steering' }], true), { text: '' })
  assert.deepEqual(words([]), { text: '' })
})

test('an agent at work is shown with what it does to a note, or says about it', () => {
  assert.equal(doing([user, said('Looking.')], true, { running: [call('bash'), call('note_edit')] }), 'note_edit')
  assert.equal(doing([user, said('Looking.'), result('note_edit')], true), 'note_edit')
  assert.deepEqual(words([user, result('note_edit'), said('Next.')], true, { running: [call('bash')] }), { text: 'Next.' })
  assert.deepEqual(words([user, result('note_edit')], true, { partial: 'And **now**' }), { text: 'And now' })
  // In a program an agent has written, the calls are inside one of another tool.
  assert.equal(doing([user], true, { running: [call('code', [call('note_edit'), call('note_comment'), call('read')])] }), 'note_comment')
  assert.deepEqual(words([user, said('Changed.'), result('note_edit')]), { text: 'Changed.' }, 'what is done is not what it does')
  assert.deepEqual(words([user, said('Changing.'), result('note_edit')], true, { running: [call('bash')] }), { text: 'Changing.' }, 'it is at something else')
  assert.deepEqual(words([user, result('note_edit'), result('bash')], true), { text: '' }, 'it was at something else since')
})

test('an answer that has not come to its end says so', () => {
  assert.deepEqual(words([user, said('Half', { interrupted: true })]), { text: 'Half', end: 'stopped' })
  assert.deepEqual(words([user, said('Before'), said('', { interrupted: true })]), { text: '', end: 'stopped' })
  assert.deepEqual(words([user, said('Looking.'), result('bash')], false, { end: 'aborted' }), { text: 'Looking.', end: 'stopped' }, 'it was stopped while a tool ran')
  assert.deepEqual(words([user], false, { end: 'aborted' }), { text: '', end: 'stopped' }, 'it was stopped before it said anything')
  assert.deepEqual(words([user, said('Done.')], false, { end: 'finished' }), { text: 'Done.' })
  assert.deepEqual(words([user, said('And so'), { kind: 'turn-max-tokens' }], false, { end: 'max-tokens' }), { text: 'And so', end: 'cut' })
  assert.deepEqual(words([user, { kind: 'turn-error', message: 'no money' }]), { text: '', failure: { message: 'no money' } })
  assert.deepEqual(words([user, said('Half'), { kind: 'turn-error', message: '', code: 'AUTH' }]), { text: 'Half', failure: { message: '', code: 'AUTH' } })
  assert.deepEqual(words([user, { kind: 'turn-error', message: 'x' }, user, said('Fine')]), { text: 'Fine' })
})

test('an answer is read the way the box wants it, also while it is written', () => {
  const chat = (partial: object | null): Chat => ({ legacy: { nodes: [user, said('**Two** things'), said('')], partial, runningCalls: [] }, timeline: { turnOrder: [], turns: new Map() } }) as unknown as Chat
  const shout: Reading = { ...reading, plain: markdown => markdown.toUpperCase() }
  assert.deepEqual(lastWords(chat(null), false, shout), { text: '**TWO** THINGS' })
  assert.deepEqual(lastWords(chat(said('and')), true, shout), { text: 'AND' })
})
