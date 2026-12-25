/** What the user asks about is not left behind the box. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bringOut } from './bring-out.ts'

const rect = (left: number, top: number, width: number, height: number): DOMRect => ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect
/** A text of 2000 in a window onto it of 600. A conversation has a field over the end of that. */
const scrollerAt = (scrollTop: number, field: DOMRect | undefined): HTMLElement => ({
  scrollTop, scrollHeight: 2000, clientHeight: 600, getBoundingClientRect: () => rect(500, 100, 500, 600),
  querySelector: () => field === undefined ? null : { getBoundingClientRect: () => field },
}) as unknown as HTMLElement
const BOX = rect(560, 400, 420, 280)

/** By how much it is scrolled. */
function scrolled(at: DOMRect | undefined, box: DOMRect | undefined, { from = 700, field }: { from?: number; field?: DOMRect } = {}): number {
  const scroller = scrollerAt(from, field)
  bringOut({ rect: () => at, scroller }, box)
  return scroller.scrollTop - from
}

test('what is behind the box comes to the middle of what is free above it', () => {
  // Free is from 100 to 400, so the middle of it is at 250.
  assert.equal(scrolled(rect(600, 500, 100, 20), BOX), 510 - 250)
})

test('nothing moves for what can be seen as it is', () => {
  assert.equal(scrolled(rect(600, 200, 100, 20), BOX), 0)
  assert.equal(scrolled(rect(510, 500, 40, 20), BOX), 0)
  assert.equal(scrolled(rect(600, 500, 100, 20), undefined), 0)
  assert.equal(scrolled(undefined, BOX), 0)
})

test('what is further down is brought up, with a box beside it or without one', () => {
  assert.equal(scrolled(rect(510, 1000, 40, 20), BOX), 1010 - 400)
  assert.equal(scrolled(rect(600, 1000, 100, 20), undefined), 1010 - 400)
})

test('of what is longer than there is room for, the beginning shows', () => {
  assert.equal(scrolled(rect(600, 350, 100, 340), BOX), 350 - 100)
})

test('nothing is brought behind the message field of a conversation', () => {
  const [box, field] = [rect(560, 480, 420, 80), rect(500, 570, 500, 130)]
  // Without a field there, the end of the text can only go to below the box.
  assert.equal(scrolled(rect(600, 500, 100, 20), box, { from: 1400 }), 510 - 630)
  assert.equal(scrolled(rect(600, 500, 100, 20), box, { from: 1400, field }), 510 - 290)
  assert.equal(scrolled(rect(510, 600, 40, 20), box, { field }), 610 - 335)
})
