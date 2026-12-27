/** What there is to know of the conversations about something while the box is away. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dsh, type Row } from '../../../test-setup/dsh.ts'
import { Store } from '../../../../md-comments/src/shared-with-plugins/client/store.ts'
import type { Talk } from '../sending/conversations.ts'
import { callerOf, standingIn, standingOf } from './standing.ts'

type Question = ReturnType<Talk['pending']['getSnapshot']> extends ReadonlyMap<string, infer Pending> ? Pending : never

class Changing<T> extends Store<T> {
  override set(value: T): void { super.set(value) }
}

function away(rows: Row[], questions: [string, Question][] = []) {
  const it = dsh(rows)
  const pending = new Changing<ReadonlyMap<string, Question>>(new Map(questions))
  const { followed, sends, sessions, workspaces } = it.talk
  const known = { followed, sends, sessions, workspaces, pending }
  return { ...it, pending, known, now: (shownByDsh?: string) => standingOf(known, 'here', shownByDsh) }
}

test('nothing is said without a message, and of what goes on elsewhere', () => {
  const { talk, now } = away([{ id: 'a', running: true }], [['a', { kind: 'approval' }]])
  assert.equal(now(), undefined)
  talk.follow('there', 'a')
  assert.equal(now(), undefined)
})

test('an agent that waits for the user comes before one that is at work, and that before an answer', () => {
  const rows: Row[] = [{ id: 'done' }, { id: 'busy' }, { id: 'asks', running: true }]
  const { talk, now, pending } = away(rows)
  talk.follow('here', 'done')
  assert.equal(now(), 'unseen')
  rows[1]!.running = true
  talk.follow('here', 'busy')
  assert.equal(now(), 'running')
  talk.follow('here', 'asks')
  pending.set(new Map([['asks', { kind: 'approval' }]]))
  assert.equal(now(), 'asking')
})

test('a message is on its way, and it is news when it did not get there', () => {
  const { talk, now } = away([])
  const sending = talk.begin('here')!
  assert.equal(now(), 'running')
  talk.finish(sending, 'no answer')
  assert.equal(now(), 'unseen')
})

test('what the user sees elsewhere on the page is no news, be it an answer or a question', () => {
  const { talk, now, pending } = away([{ id: 'a' }, { id: 'b' }])
  talk.follow('here', 'a')
  assert.deepEqual([now('a'), now('b')], [undefined, 'unseen'])
  pending.set(new Map([['a', { kind: 'approval' }]]))
  assert.deepEqual([now('a'), now('b')], [undefined, 'asking'])
})

test('a conversation that is gone or archived has nothing more to say', () => {
  const { talk, now } = away([{ id: 'archived', archived: true }], [['archived', { kind: 'approval' }]])
  talk.follow('here', 'archived')
  talk.follow('here', 'gone')
  assert.equal(now(), undefined)
})

test('the box opens with the conversation that is why the user opens it', () => {
  const rows: Row[] = [{ id: 'old' }, { id: 'done' }, { id: 'busy', running: true }, { id: 'asks', running: true }, { id: 'other' }]
  const { talk, known, pending } = away(rows, [['asks', { kind: 'approval' }]])
  const opens = (chosen?: string, shownByDsh?: string): string | undefined => callerOf(known, 'here', shownByDsh, chosen)
  assert.equal(opens('other'), undefined)
  for (const { id } of rows.slice(0, 4)) talk.follow('here', id)
  // The user has turned to a new one, or to another one that has nothing for them.
  assert.deepEqual([opens(), opens('other'), opens('busy'), opens('asks')], ['asks', 'asks', 'asks', 'asks'])
  pending.set(new Map())
  rows[3]!.running = false
  talk.unfollow('here', 'asks')
  assert.deepEqual([opens(), opens('other'), opens('done')], ['busy', 'busy', 'done'], 'an answer in the one they were in comes first')
  rows[2]!.running = false
  talk.unfollow('here', 'busy')
  assert.deepEqual([opens(), opens('old'), opens('done', 'done')], ['done', 'old', 'old'], 'what dsh shows is seen')
  // What the user has written goes somewhere else.
  talk.finish(talk.begin('here')!, 'no answer')
  assert.equal(opens(), undefined)
})

test('all that can change it is listened to, also the question itself, and only as long as somebody wants to know', () => {
  const { talk, pending, known } = away([{ id: 'a', running: true }])
  talk.follow('here', 'a')
  const state = Object.assign(new Changing<{ state: string }>({ state: 'open' }), { kind: 'question' })
  const source = standingIn(known, 'here', undefined)
  const seen: unknown[] = []
  const stop = source.subscribe(() => { seen.push(source.getSnapshot()) })
  pending.set(new Map([['a', state]]))
  state.set({ state: 'continued' })
  assert.deepEqual(seen, ['asking', 'running'])
  stop()
  state.set({ state: 'open' })
  pending.set(new Map())
  assert.equal(seen.length, 2)
})
