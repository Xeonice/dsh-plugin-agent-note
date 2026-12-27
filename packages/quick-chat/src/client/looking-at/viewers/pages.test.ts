/** Which pages a selection is on. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pagesOf } from './pages.ts'

test('a page counts when something on it is selected', () => {
  assert.deepEqual(pagesOf([{ page: 2, text: 'the end' }, { page: 3, text: 'next' }], 'the end\nnext\n'), { text: 'the end\nnext', where: { kind: 'pages', from: 2, to: 3 } })
  assert.deepEqual(pagesOf([{ page: 2, text: 'the end' }, { page: 3, text: '' }], 'the end\n'), { text: 'the end', where: { kind: 'pages', from: 2, to: 2 } })
  assert.equal(pagesOf([{ page: 2, text: ' ' }], ' \n'), undefined)
})
