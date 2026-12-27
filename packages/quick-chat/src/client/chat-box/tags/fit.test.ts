import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fitIn } from './fit.ts'

const widths = { named: [100, 100, 100], more: 50, all: 60, rest: [80, 80] }

test('as many files are named as there is room for, and the others are counted', () => {
  const at = (room: number) => fitIn(room, widths)
  assert.deepEqual(at(484), { shown: 3, isPlain: false })
  assert.deepEqual(at(483), { shown: 2, isPlain: false })
  assert.deepEqual(at(434), { shown: 2, isPlain: false })
  assert.deepEqual(at(433), { shown: 1, isPlain: false })
  assert.deepEqual(at(328), { shown: 1, isPlain: false })
  assert.deepEqual(at(327), { shown: 0, isPlain: false })
  assert.deepEqual(at(232), { shown: 0, isPlain: false })
  assert.deepEqual(at(231), { shown: 0, isPlain: true })
})

test('what is no file does not give way', () => {
  assert.deepEqual(fitIn(166, { ...widths, named: [] }), { shown: 0, isPlain: false })
  assert.deepEqual(fitIn(165, { ...widths, named: [] }), { shown: 0, isPlain: true })
  assert.deepEqual(fitIn(10, { named: [], more: 0, all: 0, rest: [] }), { shown: 0, isPlain: false })
})
