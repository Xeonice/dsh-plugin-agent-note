/** Comments stay with their text while that changes: what the page tells the Host about it, and when. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Anchor } from '../../../../md-editor/src/shared-with-plugins/both/passages.ts'
import { isAsOnDisk, madeNow, placesNow } from './report-places.ts'
import type { Thread } from '../../shared-with-plugins/both/threads.ts'

const on = (exact: string, more: Partial<Anchor> = {}): Anchor => ({ exact, prefix: '', suffix: '', at: 0, ...more })
const thread = (id: string): Thread => ({ id, passage: on('two weeks'), messages: [{ by: 'user', at: 1, text: id }] })

test('the Host hears where comments are only for a text that is what the file says', () => {
  assert.equal(isAsOnDisk({ phase: 'ready', save: 'saved' }), true)
  for (const save of ['dirty', 'saving', 'failed', 'conflict'] as const) assert.equal(isAsOnDisk({ phase: 'ready', save }), false, save)
  assert.equal(isAsOnDisk({ phase: 'missing', save: 'saved' }), false)
  // The page still shows the text of before, and would put the comments back to where they were in that.
  assert.equal(isAsOnDisk({ phase: 'ready', save: 'saved', stale: new Error('offline') }), false)
})

test('the Host hears of the comments that have moved, and not of one that is only being written', () => {
  const moved = [{ id: 'a', anchor: on('three weeks') }, { id: 'draft', anchor: on('later') }]
  assert.deepEqual(placesNow(moved, [thread('a'), thread('b')]), { kind: 'place', passages: { a: on('three weeks') } })
  assert.equal(placesNow(moved, [thread('b')]), undefined)
  assert.equal(placesNow([], [thread('a')]), undefined)
})

test('a comment is made on its text as it is by then, also when the user has changed that while writing', () => {
  const change = { kind: 'add', text: 'Is that enough?', passage: on('two weeks') } as const
  const now = on('three weeks', { original: 'two weeks' })
  assert.deepEqual(madeNow(change, [{ id: 'a', anchor: on('other') }, { id: 'draft', anchor: now }], 'draft'), { ...change, passage: now })
  assert.equal(madeNow(change, [{ id: 'a', anchor: on('other') }], 'draft'), change)
})
