/** When the box is open, and what it says about the last try. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ARRIVED, answered, calmed, closed, early, failed, got, hinted, opened, pressed, turned, type Step, type Visit } from './visit.ts'

const after = (...steps: readonly Step[]): Visit => steps.reduce((visit, step) => step(visit), ARRIVED)

test('the box opens once a conversation has the message, unless the user has closed it since, or is asked something', () => {
  assert.equal(after(pressed(false), got('s', false)).isWanted, true)
  assert.equal(after(opened, pressed(true), closed, got('s', false)).isWanted, false, 'the user has closed it on the way')
  assert.equal(after(opened, closed, pressed(true), got('s', false)).isWanted, true, 'they had closed it before')
  assert.equal(after(pressed(true), got('s', true)).isWanted, false, 'a question would take the focus')
  assert.equal(after(opened, pressed(true), got('s', true)).isWanted, true, 'it is open already')
  // It would open by itself as soon as there is a conversation.
  assert.equal(after(opened, pressed(false)).isWanted, false)
})

test('each message that gets there is another one to show the end of, until the box is closed or shows another conversation', () => {
  const step = got('s', false)
  assert.notEqual(after(step).latest, after(got('s', false)).latest)
  assert.equal(step(ARRIVED).latest, step(ARRIVED).latest, 'React may take a step twice')
  assert.equal(after(step, closed).latest, undefined)
  assert.equal(after(step, turned).latest, undefined, 'the user has gone to another conversation')
})

test('a hint is there until the question is another one, and nothing is drawn for what does not change', () => {
  assert.deepEqual([early(true), early(false)].map(step => after(step).isWanted), [true, false])
  assert.equal(after(opened, early(false)).isWanted, true)
  assert.equal(after(early(false), answered).isEarly, false)
  for (const step of [answered, calmed]) assert.equal(step(ARRIVED), ARRIVED)
  assert.deepEqual([after(hinted('x')).hint, after(hinted('x'), calmed).hint, after(hinted('x'), pressed(true)).hint], ['x', undefined, undefined])
  assert.deepEqual([after(failed('x')).problem, after(failed('x'), calmed).problem, after(failed('x'), pressed(true)).problem], ['x', undefined, undefined])
})
