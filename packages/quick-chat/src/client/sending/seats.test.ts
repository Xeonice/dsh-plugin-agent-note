/** The text in a message field belongs to the box as long as it is there, and to dsh again after that. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { NOTHING, type Written } from '../../shared-with-plugins/client/written.ts'
import { Seats } from './seats.ts'

const say = (text: string): Written => ({ text, references: [] })

function fieldWith(text: string) {
  const listeners = new Set<() => void>()
  let draft = say(text)
  return {
    get draft() { return draft },
    get written() { return draft },
    put: (next: Written) => {
      draft = next
      for (const listener of [...listeners]) listener()
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}

test('a box has its own text in the field, and gives back what was there', () => {
  const [seats, field, heard] = [new Seats(), fieldWith('in dsh'), [] as string[]]
  const leave = seats.take('s', field, say('in the box'), ({ text }) => { heard.push(text) })
  assert.equal(field.draft.text, 'in the box')
  field.put(say('in the box, and more'))
  assert.equal(leave(), false)
  // What dsh has is not the box's to know.
  field.put(NOTHING)
  assert.deepEqual([field.draft.text, heard], ['', ['in the box, and more']])
  const again = seats.take('s', field, NOTHING, () => {})
  field.put(say('x'))
  again()
  assert.equal(field.draft.text, '')
})

test('of two boxes, the later one has the field, and what was there first comes back whichever goes first', () => {
  for (const isFirstGone of [true, false]) {
    const [seats, field, heard] = [new Seats(), fieldWith('in dsh'), [] as string[]]
    const take = (name: string): (() => boolean) => seats.take('s', field, say(name), ({ text }) => { heard.push(`${name}: ${text}`) })
    const [one, other] = [take('one'), take('other')]
    field.put(say('x'))
    assert.deepEqual(heard, ['other: x'])
    const [first, second] = isFirstGone ? [one, other] : [other, one]
    assert.equal(first(), true)
    assert.equal(field.draft.text, isFirstGone ? 'x' : 'one')
    field.put(say('y'))
    assert.equal(heard.at(-1), isFirstGone ? 'other: y' : 'one: y')
    assert.equal(second(), false)
    assert.equal(field.draft.text, 'in dsh')
  }
})
