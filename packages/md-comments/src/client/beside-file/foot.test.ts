/** What the page says there is to do with the comments on a file: the number on the button, and the line below the list. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { countOf, leftIn } from './foot.ts'
import type { Outcome, Thread } from '../../shared-with-plugins/both/threads.ts'
import { speak } from '../../../test-setup/speak.ts'

const user = { by: 'user', at: 1, text: 'a comment' } as const
const unsent: Thread = { id: 'unsent', messages: [user] }
const sent: Thread = { id: 'sent', messages: [user], sent: { session: 's', messages: 1 } }
const answered = (outcome: Outcome): Thread => ({ id: outcome, messages: [user, { by: 'agent', at: 2, text: 'an answer', outcome }], sent: { session: 's', messages: 2 } })
const closed: Thread = { ...answered('question'), resolved: true }
const { zh, en } = speak

test('the button counts what an agent cannot go on without, or else all that is open', () => {
  assert.deepEqual(countOf([]), { count: 0, isToDecide: false })
  assert.deepEqual(countOf([closed]), { count: 0, isToDecide: false })
  assert.deepEqual(countOf([unsent, sent, answered('changed'), closed]), { count: 3, isToDecide: false })
  assert.deepEqual(countOf([unsent, answered('changed'), answered('question')]), { count: 1, isToDecide: true })
})

test('once agents have answered, the line says what is left, and nothing while the user can only wait', () => {
  const left = (...threads: Thread[]): string | undefined => leftIn(threads, [], zh)
  assert.equal(left(answered('question'), answered('changed'), answered('declined')), '1 条要你定，另 2 条看过就可以解决')
  assert.equal(left(answered('question')), '1 条要你定')
  assert.equal(left(answered('changed'), answered('declined')), '2 条看过就可以解决')
  assert.equal(left(answered('changed'), sent, closed), '1 条看过就可以解决')
  assert.equal(left(sent), undefined)
  assert.equal(left(closed), undefined)
  assert.equal(left(), undefined)
  assert.equal(leftIn([answered('question'), answered('changed')], [], en), 'For you to decide: 1, to read and resolve: 1')
})

test('what there is to send comes before that, also what an agent has left without an answer', () => {
  assert.equal(leftIn([answered('changed'), unsent], [], zh), undefined)
  assert.equal(leftIn([answered('changed'), sent], ['sent'], zh), undefined)
})
