/** Which lines a selection is. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { linesOf } from './lines.ts'

const FILE = 'one\ntwo\n\n  four\nfive\n'
/** What is said when this is selected in the file. */
const at = (selected: string) => linesOf(FILE.slice(0, FILE.indexOf(selected)), selected)
const lines = (from: number, to: number) => ({ kind: 'lines', from, to })

test('lines are counted from the first to the last that has something of it', () => {
  assert.deepEqual(at('wo'), { text: 'wo', where: lines(2, 2) })
  assert.deepEqual(at('two\n\n  fo'), { text: 'two\n\n  fo', where: lines(2, 4) })
})

test('a break at either end takes no other line in', () => {
  assert.deepEqual(at('two\n'), { text: 'two', where: lines(2, 2) })
  assert.deepEqual(at('\n\n  four\n'), { text: '  four', where: lines(4, 4) })
})

test('there is nothing in empty lines', () => {
  assert.equal(at('\n\n  '), undefined)
})
