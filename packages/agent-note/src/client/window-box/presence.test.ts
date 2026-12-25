/** On which pages the box over the window is. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hasPlace, PresenceStore } from './presence.ts'

test('it is wherever dsh shows a conversation, and never where notes have their own', () => {
  assert.equal(hasPlace(null, false, undefined), true)
  assert.equal(hasPlace('agent-notes', true, 'running'), false)
})

test('on other pages, it is there only when the user has something in it, or to come back to', () => {
  assert.deepEqual([hasPlace('plugins', false, undefined), hasPlace('plugins', true, undefined), hasPlace('plugins', false, 'unseen'), hasPlace('plugins', false, 'running')], [false, true, true, true])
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
