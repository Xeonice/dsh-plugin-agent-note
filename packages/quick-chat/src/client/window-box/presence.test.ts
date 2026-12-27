/** On which pages the box over the window is. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hasPlace, PresenceStore } from './presence.ts'

test('it is wherever dsh shows a conversation, and never on a page with another one', () => {
  assert.equal(hasPlace(null, false, false, undefined), true)
  assert.equal(hasPlace('notes', true, true, 'running'), false)
})

test('on other pages, it is there only when the user has something in it, or to come back to', () => {
  assert.deepEqual([hasPlace('plugins', false, false, undefined), hasPlace('plugins', false, true, undefined), hasPlace('plugins', false, false, 'unseen'), hasPlace('plugins', false, false, 'running')], [false, true, true, true])
})

test('each time the user turns to it is another occasion', () => {
  const presence = new PresenceStore()
  presence.open()
  const { occasion } = presence.getSnapshot()
  presence.open()
  assert.notEqual(presence.getSnapshot().occasion, occasion)
  presence.putAway()
  assert.equal(presence.getSnapshot().isOpen, false)
})
