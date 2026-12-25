/** In which order the column lists comments, and which changes one of them can take back. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { PlacedComment, TextChange } from 'dsh-plugin-md-editor/client'
import type { Anchor } from '../../../../md-editor/src/shared-with-plugins/both/passages.ts'
import type { Message, Thread } from '../both/threads.ts'
import { changesFor, listed } from './placed.ts'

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

test('nothing is called lost before there is an editor to look for it in', () => {
  assert.deepEqual(listed([thread('a')], []).map(({ isLost }) => isLost), [false])
})

test('a comment offers to take back the changes in its text, and those right beside it, but no others', () => {
  const change = (id: string, from: number, to: number): TextChange => ({ id, from, to, removed: '', added: '' })
  const changes = [change('before', 0, 9), change('touching', 5, 10), change('removed', 12, 12), change('across', 14, 30), change('after', 16, 20)]
  assert.deepEqual(changesFor({ from: 10, to: 15 }, { changes }).map(({ id }) => id), ['touching', 'removed', 'across'])
  assert.deepEqual(changesFor({}, { changes }), [])
})
