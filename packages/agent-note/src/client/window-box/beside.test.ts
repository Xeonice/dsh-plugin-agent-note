/** Where the bar for selected text stands. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { besideOf } from './beside.ts'

const window = { width: 1280, height: 800 }
const room = { left: 700, right: 1280, top: 100, bottom: 800 }
const bar = { width: 84, height: 32 }
const block = (left: number, right: number, top: number, bottom: number) => ({ left, right, top, bottom })

test('the bar is above the middle of what is selected', () => {
  assert.deepEqual(besideOf(block(800, 1000, 400, 440), room, bar, window), { left: 858, top: 362 })
})

test('where there is no room above, it is below', () => {
  assert.deepEqual(besideOf(block(800, 1000, 120, 160), room, bar, window), { left: 858, top: 166 })
  // All that is to be seen is selected.
  assert.deepEqual(besideOf(block(800, 1000, 100, 800), room, bar, window), { left: 858, top: 760 })
})

test('it is not in front of the box while it has room beside that', () => {
  const box = block(844, 1264, 376, 736)
  // Selected lines go on behind the box, and those above it or beside it have nothing to do with it.
  assert.deepEqual(besideOf(block(720, 1000, 440, 500), room, bar, window, box), { left: 754, top: 402 })
  assert.deepEqual(besideOf(block(720, 1000, 200, 500), room, bar, window, box), { left: 818, top: 162 })
  assert.deepEqual(besideOf(block(720, 800, 440, 460), room, bar, window, box), { left: 718, top: 402 })
  // The user has moved it to the left.
  assert.deepEqual(besideOf(block(720, 1250, 440, 500), room, bar, window, block(680, 1100, 376, 736)), { left: 1106, top: 402 })
  // There is none. The bar is over the box then.
  assert.deepEqual(besideOf(block(860, 1000, 440, 500), room, bar, window, box), { left: 888, top: 402 })
  assert.deepEqual(besideOf(block(780, 1000, 440, 500), { ...room, left: 780 }, bar, window, box), { left: 848, top: 402 })
})

test('it stays in the window', () => {
  assert.equal(besideOf(block(1240, 1280, 400, 420), room, bar, window).left, 1188)
  assert.equal(besideOf(block(0, 20, 400, 420), { ...room, left: 0 }, bar, window).left, 8)
})
