/** Closing a comment is seeing what was changed for it, and only that. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Remarks } from '../../../../md-editor/src/client/comments-and-changes/remarks.ts'
import { openWith } from '../../../../md-editor/test-setup/remarks.ts'
import type { Message, Thread } from '../../both/contract.ts'
import { leftAfter } from './closing.ts'

const PLAN = '# 计划\n\n先观察一周再说。\n\n然后全量发布。\n\n每天看一次日志。\n'
const DONE = '# 计划\n\n先观察三天再说。\n\n然后分批发布。\n\n每天看一次日志。\n'

const user: Message = { by: 'user', at: 1, text: 'a comment' }
const answer: Message = { by: 'agent', at: 2, text: 'done', session: 's', outcome: 'changed' }
const thread = (id: string, exact?: string, messages: readonly Message[] = [user, answer]): Thread =>
  ({ id, messages, sent: { session: 's', messages: messages.length }, ...exact === undefined ? {} : { passage: { exact, prefix: '', suffix: '', at: 0 } } })

/** What is still to be seen in the note once the user closes a comment, by what was added there. */
function left(id: string, ...threads: readonly Thread[]): readonly string[] | undefined {
  const remarks = new Remarks()
  const { theirs } = openWith(remarks, PLAN)
  remarks.comment(threads.flatMap(({ id, passage }) => passage === undefined ? [] : [{ id, anchor: passage }]))
  theirs(DONE)
  const shown = remarks.getSnapshot()
  return leftAfter(id, threads, shown)?.map(id => shown.changes.find(change => change.id === id)!.added)
}

const week = thread('week', '观察一周')
const all = thread('all', '全量发布')

test('what was changed for the other comments is left', () => {
  assert.deepEqual(left('week', week, all), ['分批'])
  assert.deepEqual(left('all', week, all), ['三天'])
  // Also when nobody has said yet what was done for them.
  assert.deepEqual(left('week', week, thread('all', '全量发布', [user])), ['分批'])
})

test('nothing is left without another comment that something can have been changed for', () => {
  assert.deepEqual(left('week', week), [])
  assert.deepEqual(left('week', week, { ...all, resolved: true }), [])
  assert.deepEqual(left('week', week, thread('all', '全量发布', [user, { ...answer, outcome: 'declined' }])), [])
  assert.deepEqual(left('week', week, { id: 'new', messages: [user], passage: all.passage! }), [])
})

test('what was changed for a comment on the whole note is all of it', () => {
  assert.deepEqual(left('whole', thread('whole'), week, all), [])
})

test('a comment that no change is to be seen for is only closed', () => {
  assert.equal(left('log', thread('log', '每天看一次日志'), week), undefined)
  assert.equal(left('week', thread('week', '观察一周', [user, { ...answer, outcome: 'declined' }]), all), undefined)
  assert.equal(left('week', thread('week', '观察一周', [user, { ...answer, reverted: true }]), all), undefined)
  // The user has gone on, and nobody has answered that.
  assert.equal(left('week', thread('week', '观察一周', [user, answer, { ...user, at: 3 }]), all), undefined)
  assert.equal(left('none', week, all), undefined)
})
