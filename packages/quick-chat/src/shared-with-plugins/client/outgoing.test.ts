/** What any message to a conversation has, and what is said when one fails. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { WordedError, isWorded, nameFrom } from './outgoing.ts'

test('a new conversation is called after the first line, or something else', () => {
  assert.deepEqual(['', ' \n ', 'One line\r\n\r\nmore', '一'.repeat(30)].map(text => nameFrom(text, 'else')), ['else', 'else', 'One line', `${'一'.repeat(24)}…`])
})

test('what is said as it is can come from another plugin, with a copy of the class', () => {
  class Copied extends Error { readonly isWorded = true }
  assert.deepEqual([new WordedError('x'), new Copied('x'), new Error('x'), { isWorded: true }, undefined].map(isWorded), [true, true, false, false, false])
})
