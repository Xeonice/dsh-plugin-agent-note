/** What the box goes by of what other plugins tell it. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Reading } from './chat-box/last-words.ts'
import { Guests } from './guests.ts'

const readingOf = (name: string): Reading => ({ plain: text => `${name}: ${text}`, doing: () => name })
const call = {} as never

test('what an agent says is there as it is, until somebody knows better, and again when they are gone', () => {
  const guests = new Guests()
  const { getSnapshot } = guests.reading
  assert.equal(getSnapshot().plain('# One\n\n- **two**'), 'One two')
  assert.equal(getSnapshot().doing(call), undefined)
  const plain = getSnapshot()
  guests.join({ page: 'without a word about that' })
  assert.equal(getSnapshot(), plain, 'React takes another one for news')
  const leave = guests.join({ reading: { getSnapshot: () => readingOf('a'), subscribe: () => () => {} } })
  guests.join({ reading: { getSnapshot: () => readingOf('b'), subscribe: () => () => {} } })
  assert.equal(getSnapshot().plain('x'), 'a: x')
  leave()
  assert.equal(getSnapshot().plain('x'), 'b: x')
})

test('whoever reads along hears of it when there is something new, from whom it may be', () => {
  const guests = new Guests()
  const following = new Set<() => void>()
  let heard = 0
  const stop = guests.reading.subscribe(() => { heard += 1 })
  const leave = guests.join({ reading: { getSnapshot: () => readingOf('a'), subscribe: (listener) => { following.add(listener); return () => { following.delete(listener) } } } })
  assert.deepEqual([heard, following.size], [1, 1])
  for (const listener of following) listener()
  assert.equal(heard, 2)
  leave()
  assert.deepEqual([heard, following.size], [3, 0])
  stop()
  guests.join({})
  assert.equal(heard, 3)
})

test('a file has its quotes under headings when any of them says so', () => {
  const guests = new Guests()
  assert.equal(guests.saysHeadings('/a.md'), false)
  guests.join({})
  const leave = guests.join({ saysHeadings: path => path === '/a.md' })
  assert.deepEqual(['/a.md', '/b.md'].map(guests.saysHeadings), [true, false])
  leave()
  assert.equal(guests.saysHeadings('/a.md'), false)
})
