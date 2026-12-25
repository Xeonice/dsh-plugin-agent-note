/** What is said of a passage in Markdown that dsh shows. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { passageOf } from './markdown.ts'

test('a passage has about its line, or else the heading it is under', () => {
  const source = '# Rules\n\nAs *they* are.\n\nTwice. Twice.\n'
  assert.deepEqual(passageOf({ text: 'they are.\n', heading: 'Rules', source }), { text: 'they are.', where: { kind: 'lines', from: 3, to: 3, isAbout: true } })
  assert.deepEqual(passageOf({ text: 'Twice', heading: 'Rules', source }), { text: 'Twice', where: { kind: 'heading', heading: 'Rules' } })
  assert.deepEqual(passageOf({ text: 'they', heading: undefined, source: undefined }), { text: 'they' })
  assert.equal(passageOf({ text: ' \n', heading: 'Rules', source }), undefined)
})
