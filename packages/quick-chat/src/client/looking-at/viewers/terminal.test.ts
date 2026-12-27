/** What is left of a selection in a terminal. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { outputOf } from './terminal.ts'

test('a terminal fills its lines up, and that is not kept', () => {
  assert.equal(outputOf('\n  one   \n\ntwo  \n   \n'), '  one\n\ntwo')
  assert.equal(outputOf('   \n '), '')
})
