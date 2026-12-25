/** What the user has begun to write beside a file, and when a field may take the keyboard. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Fields, fieldOf, takesKeyboard } from '../src/client/fields.ts'

test('what was written in a field that has no use any more goes on in another one', () => {
  const fields = new Fields('test.move')
  const [edit, reply] = [fieldOf('/w/plan.md', 'a1', 'edit'), fieldOf('/w/plan.md', 'a1', 'reply')]
  assert.equal(fields.move(edit, reply), false)
  assert.equal(fields.size, 0)
  // A field from which everything was taken out has been changed, but there is nothing to go on with.
  fields.keep(edit, ' ', 'before')
  assert.deepEqual([fields.move(edit, reply), [...fields]], [false, []])
  fields.keep(edit, 'changed', 'before')
  assert.deepEqual([fields.move(edit, reply), [...fields]], [true, [[reply, 'changed']]])
  fields.keep(edit, 'and more', 'before')
  assert.deepEqual([fields.move(edit, reply), [...fields]], [true, [[reply, 'changed\n\nand more']]])
})

test('a field takes the keyboard once each time the user asks for it, and never by itself', () => {
  const asked = {}
  assert.deepEqual([takesKeyboard(asked), takesKeyboard(asked), takesKeyboard({ ...asked }), takesKeyboard(undefined)], [true, false, true, false])
})
