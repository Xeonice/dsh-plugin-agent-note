/** What a PDF has for the characters people write. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { asWritten } from './characters.ts'

test('letters drawn as one come apart, and radicals become the characters they look like', () => {
  assert.equal(asWritten('ﬁrst oﬃce'), 'first office')
  assert.equal(asWritten('⽣成这⼀批的⻔槛'), '生成这一批的门槛')
})

test('what is written on purpose stays', () => {
  assert.equal(asWritten('①（全角）10² ™，½'), '①（全角）10² ™，½')
})
