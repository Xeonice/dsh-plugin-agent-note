/** A double click on a button that goes away does not press what comes into its place. */
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { dropRestOfClicks } from '../src/client/clicks.ts'

afterEach(() => { Reflect.deleteProperty(globalThis, 'window') })

/** A page with one button on it. A click gets there after the window has let it through. */
function page(press: () => void) {
  const target = new EventTarget()
  Object.defineProperty(globalThis, 'window', { configurable: true, value: target })
  let count = 0
  return {
    /** @param detail - as browsers count: which click in a row it is, and 0 for one from the keyboard. */
    click: (detail: number) => {
      const event = Object.assign(new Event('click', { cancelable: true }), { detail })
      target.dispatchEvent(event)
      if (event.cancelBubble) return
      count += 1
      press()
    },
    count: () => count,
  }
}

test('the second click of a double click, and any after it, press nothing', () => {
  const { click, count } = page(dropRestOfClicks)
  for (const detail of [1, 2, 3]) click(detail)
  assert.equal(count(), 1)
})

test('the next click counts again, with the mouse as with the keyboard', () => {
  const { click, count } = page(dropRestOfClicks)
  for (const detail of [1, 2, 1, 2, 0, 0]) click(detail)
  assert.equal(count(), 4)
})
