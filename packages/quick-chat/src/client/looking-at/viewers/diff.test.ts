/** What is said of the lines selected in a diff. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { changeOf, type DiffLine } from './diff.ts'

const line = (sign: DiffLine['sign'], old: number | undefined, now: number | undefined, text: string): DiffLine => ({ sign, old, new: now, text })
const same = line(' ', 4, 5, 'same')
const gone = line('-', 5, undefined, 'was')
const added = line('+', undefined, 6, 'is')

test('lines are those of the file as it is now', () => {
  assert.deepEqual(changeOf([same, added]), { text: 'same\nis', where: { kind: 'lines', from: 5, to: 6 } })
})

test('what is gone is marked, as nobody would find it in the file', () => {
  assert.deepEqual(changeOf([same, gone, added]), { text: '  same\n- was\n+ is', where: { kind: 'lines', from: 5, to: 6 } })
  assert.deepEqual(changeOf([gone]), { text: '- was', where: { kind: 'lines', from: 5, to: 5, isAbout: true } })
})

test('lines of which nothing is selected do not count at the ends', () => {
  const empty = line(' ', 9, 10, '')
  assert.deepEqual(changeOf([empty, added, empty, same, empty]), { text: 'is\n\nsame', where: { kind: 'lines', from: 5, to: 10 } })
  assert.equal(changeOf([empty]), undefined)
})
