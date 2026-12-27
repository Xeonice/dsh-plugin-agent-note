/** Where the box over the window rests: in the corner, and out of the way of what the user needs there. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { besideOf, openHeight, restOver } from './rest.ts'

const window = { width: 1280, height: 800 }
const box = { width: 420, height: 120 }
const open = { width: 420, height: 360 }
const round = { width: 44, height: 44 }
type Block = Parameters<typeof restOver>[0][number]
const field = (left: number, right: number, top: number, bottom = 800): Block => ({ left, right, top, bottom })
const below = (blocks: readonly Block[], size = box): number => restOver(blocks, window, size).below

test('beside the conversation, it is in the corner', () => {
  assert.equal(below([]), 64)
  // With a file open on the right, dsh's field ends where that begins.
  assert.equal(below([field(280, 697, 670)]), 64)
})

test('over the conversation, it is right above the field, however high that is', () => {
  assert.equal(below([field(280, 1273, 670)]), 144)
  assert.equal(below([field(280, 1273, 520)]), 294)
  // A little under the box is enough.
  assert.equal(below([field(280, 850, 670)]), 144)
  assert.equal(below([field(280, 844, 670)]), 64)
})

test('a field elsewhere on the page is not in the way', () => {
  // In the middle, as it is before the first message.
  assert.equal(below([field(280, 1273, 300, 540)]), 64)
  // It is lower than the box.
  assert.equal(below([field(280, 1273, 740)]), 64)
  // The one that is in the way counts, among several.
  assert.equal(below([field(280, 844, 400), field(280, 1273, 700)]), 114)
})

test('with all of a conversation, it goes over a field in the middle that it would cover', () => {
  assert.deepEqual(restOver([field(280, 1273, 392, 508)], window, open), { below: 422, room: 334 })
  assert.equal(below([field(280, 1273, 392, 508)], round), 64)
  // There is room for it beside that, or below.
  assert.equal(below([field(280, 840, 392, 508)], open), 64)
  assert.equal(restOver([field(640, 1553, 220, 336)], { width: 1600, height: 1000 }, open).below, 64)
})

test('where there is no room for all of it, it is where there is most, and not as high', () => {
  const resting = restOver([field(16, 677, 342, 458)], { width: 700, height: 700 }, open)
  assert.deepEqual(resting, { below: 372, room: 284 })
  assert.equal(openHeight(resting), 284)
  assert.equal(openHeight(restOver([], window, open)), 360)
  // It has to be of use all the same.
  assert.equal(openHeight(restOver([field(16, 677, 202, 318)], { width: 700, height: 420 }, open)), 240)
})

test('it covers no button that is above the field, or below the comments on a text', () => {
  const [seat, toEnd] = [field(280, 1273, 670), field(1083, 1117, 620, 654)]
  assert.equal(below([seat, toEnd]), 194)
  // The round button is beside that one.
  assert.equal(below([seat, toEnd], round), 144)
  // With one line below the comments, that is lower than the box. With two, it is above both.
  const [send, again] = [field(705, 1280, 753), field(705, 1280, 706, 753)]
  for (const size of [round, box, open]) assert.deepEqual([below([send], size), below([send, again], size)], [64, 108])
})

test('beside a file it is nearly as wide as that, in the middle of it', () => {
  assert.deepEqual(besideOf({ left: 792, right: 1440 }, 1440), { width: 616, right: 16 })
  // No line in it is to be longer than one can read,
  assert.deepEqual(besideOf({ left: 440, right: 1440 }, 1440), { width: 760, right: 120 })
  // and in the narrowest one, it is still of use, and not outside of the window.
  assert.deepEqual(besideOf({ left: 1200, right: 1440 }, 1440), { width: 240, right: 16 })
  // Something else is to the right of that.
  assert.deepEqual(besideOf({ left: 400, right: 1000 }, 1440), { width: 568, right: 456 })
})

test('it stays below what dsh has over all of its page', () => {
  assert.equal(restOver([], window, open, 44).room - restOver([], window, open, 84).room, 40)
})
