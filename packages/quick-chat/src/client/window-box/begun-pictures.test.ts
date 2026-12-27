/** What is left after a reload of the pictures in the box over the window. */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import type { Picture } from '../../shared-with-plugins/client/outgoing.ts'
import { BegunPictures } from './begun-pictures.ts'
import { WINDOW } from './subject.ts'

const kept = new Map<string, string>()
Object.assign(globalThis, { sessionStorage: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value) } } })
beforeEach(() => { kept.clear() })

const picture = (id: string, size = 4): Picture => ({ id, name: `${id}.png`, mediaType: 'image/png', data: 'A'.repeat(size) })
const ids = (store: BegunPictures): string[] => store.of(WINDOW).map(({ id }) => id)

test('pictures are still there after a reload, until a message has them', () => {
  const before = new BegunPictures()
  before.add(WINDOW, [picture('a'), picture('b')])
  const after = new BegunPictures()
  assert.deepEqual(after.of(WINDOW), [picture('a'), picture('b')])
  after.takeOut(WINDOW, [picture('a')])
  assert.deepEqual(ids(new BegunPictures()), ['b'])
  after.takeOut(WINDOW, [picture('b')])
  assert.deepEqual(ids(new BegunPictures()), [])
})

test('what is too large for the browser is there until the page is reloaded', () => {
  const before = new BegunPictures()
  before.add(WINDOW, [picture('small'), picture('large', 4_000_000), picture('other')])
  assert.deepEqual(ids(before), ['small', 'large', 'other'])
  assert.deepEqual(ids(new BegunPictures()), ['small', 'other'])
})

test('what was kept by something else is left alone', () => {
  new BegunPictures().add(WINDOW, [picture('a')])
  const [key] = [...kept.keys()]
  kept.set(key!, JSON.stringify([['a', picture('a')], ['b', { ...picture('b'), mediaType: 'text/html' }], ['c', null], ['d', { id: 'd' }]]))
  assert.deepEqual(ids(new BegunPictures()), ['a'])
})
