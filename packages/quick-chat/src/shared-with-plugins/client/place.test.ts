/** Where the message box is over a note. */
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { LOWER_MIDDLE, LOWER_RIGHT, LOWEST, PlaceStore, ROOM_FOR_LINE, placeAt, restOf, type Place } from './place.ts'

const room = { width: 700, height: 600 }
const closed = { width: 560, height: 44 }
const open = { width: 560, height: 400 }
const elsewhere: Place = { x: 0.25, y: 0.75 }

/** What is free on the left of the box and below it, as the stylesheet makes it of its place while the box is moved. */
const gaps = ({ x, y }: Place, box: typeof closed, within = room) => ({ left: (within.width - box.width) * x, below: Math.min(within.height * y, within.height - box.height) })

test('a box stays where it is put', () => {
  for (const box of [closed, open]) for (const [left, below] of [[20, 30], [110, 150], [40, 90]] as const) {
    const now = gaps(placeAt(left, below, room, box, LOWER_MIDDLE), box)
    assert.ok(Math.abs(now.left - left) < 1e-9 && Math.abs(now.below - below) < 1e-9)
  }
})

test('a box does not leave its room', () => {
  assert.deepEqual(placeAt(-500, 9000, room, closed, elsewhere), { x: 0, y: 1 })
  assert.deepEqual(placeAt(9000, -500, room, open, elsewhere), { x: 1, y: 0 })
})

test('close to the middle and to the edges, the box goes all the way', () => {
  assert.deepEqual(placeAt(70 + 7, 7, room, closed, elsewhere), LOWER_MIDDLE)
  assert.equal(placeAt(70 - 7, 300, room, closed, elsewhere).x, 0.5)
  assert.equal(placeAt(7, 300, room, closed, elsewhere).x, 0)
  assert.equal(placeAt(140 - 7, 300, room, closed, elsewhere).x, 1)
  assert.equal(placeAt(0, room.height - closed.height - 7, room, closed, elsewhere).y, 1)
  assert.deepEqual(placeAt(9, 9, room, closed, elsewhere), { x: 9 / 140, y: 9 / 600 })
})

test('an open box at the upper end was put there, or only has no room', () => {
  const highest = room.height - open.height
  // Closed, this one is higher up. The user has moved it to the side.
  assert.deepEqual(placeAt(0, highest, room, open, elsewhere), { x: 0, y: 0.75 })
  assert.equal(placeAt(0, highest - 7, room, open, elsewhere).y, 0.75)
  assert.equal(placeAt(0, highest - 9, room, open, elsewhere).y, (highest - 9) / 600)
  assert.equal(placeAt(0, highest + 9, room, open, elsewhere).y, 1)
  assert.equal(placeAt(0, highest, room, open, LOWER_MIDDLE).y, 1)
})

test('an open box that is moved to the side goes back to where it was, also with a little room above it', () => {
  const highest = room.height - open.height
  for (const free of [0, 1, 4, 7, 8, 20]) {
    const before = { x: 0.5, y: (highest - free) / room.height }
    const { y } = placeAt(30, gaps(before, open).below, room, open, before)
    assert.ok(Math.abs(y - before.y) < 1e-9, `${free} above it`)
  }
  // Moved up to the upper end, or pushed further than it can go, it is meant to go there.
  assert.equal(placeAt(30, highest - 3, room, open, { x: 0.5, y: (highest - 20) / room.height }).y, 1)
  assert.equal(placeAt(30, highest + 9, room, open, { x: 0.5, y: (highest - 4) / room.height }).y, 1)
})

test('let go of close to the lower end, a box goes there, or makes room for a line below it', () => {
  const at = (below: number): Place => ({ x: 0.25, y: below / room.height })
  for (const below of [0, 9, ROOM_FOR_LINE / 2 - 1]) assert.deepEqual(restOf(at(below), room.height), { x: 0.25, y: LOWEST })
  for (const below of [ROOM_FOR_LINE / 2 + 1, ROOM_FOR_LINE, 300]) assert.deepEqual(restOf(at(below), room.height), at(below))
})

test('let go of close to the upper end, a box goes there, or makes room for the title above it', () => {
  /** What is free above the closed box then. */
  const aboveOf = (above: number): number => room.height - closed.height - restOf({ x: 0.25, y: 1 - (closed.height + above) / room.height }, room.height).y * room.height
  assert.equal(restOf({ x: 0.25, y: 1 }, room.height).y, 1)
  for (const above of [0, 9, 21]) assert.equal(restOf({ x: 0.25, y: 1 - (closed.height + above) / room.height }, room.height).y, 1, `${above}`)
  for (const above of [23, 40, 44]) assert.ok(Math.abs(aboveOf(above) - 44) < 1e-9, `${above}`)
  for (const above of [45, 100, 400]) assert.ok(Math.abs(aboveOf(above) - above) < 1e-9, `${above}`)
})

test('an open box is held where it is drawn, and that is higher than its place when the window has got lower', () => {
  // Drawn, this one leaves 60 free below it, of the 64 that a box always leaves there if it can.
  const [low, before] = [{ width: 700, height: 460 }, { x: 0.5, y: 44 / 460 }]
  const { x, y } = placeAt(20, 60, low, open, before)
  assert.equal(x, 20 / 140)
  assert.ok(Math.abs(y * low.height - ROOM_FOR_LINE) < 1e-9)
  assert.deepEqual(restOf({ x, y }, low.height), { x, y })
})

test('a box that has nowhere to go in one direction keeps its place in that', () => {
  assert.deepEqual(placeAt(0, 100, { width: 400, height: 600 }, { width: 400, height: 44 }, elsewhere), { x: 0.25, y: 100 / 600 })
  assert.deepEqual(placeAt(35, 0, { width: 700, height: 300 }, { width: 560, height: 300 }, elsewhere), { x: 0.25, y: 0.75 })
  // Hardly anywhere to go is no different.
  assert.deepEqual(placeAt(35, 10, { width: 700, height: 410 }, open, elsewhere), { x: 0.25, y: 0.75 })
  assert.equal(placeAt(5, 100, { width: 570, height: 600 }, closed, elsewhere).x, 0.25)
  assert.deepEqual(placeAt(0, 0, { width: 0, height: 0 }, { width: 0, height: 0 }, elsewhere), elsewhere)
})

/** @returns what is stored. */
function storage(t: TestContext): Map<string, string> {
  const stored = new Map<string, string>()
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => { stored.set(key, value) }, removeItem: (key: string) => { stored.delete(key) } },
  })
  t.after(() => { if (before === undefined) Reflect.deleteProperty(globalThis, 'localStorage'); else Object.defineProperty(globalThis, 'localStorage', before) })
  return stored
}

test('the place of the box is there the next time, and one that makes no sense is not', (t) => {
  const stored = storage(t)
  const make = (): PlaceStore => new PlaceStore('here', LOWER_MIDDLE)
  assert.equal(make().getSnapshot(), LOWER_MIDDLE)
  make().put(elsewhere)
  assert.deepEqual(make().getSnapshot(), elsewhere)
  for (const wrong of ['', 'null', '{', '[]', '{"x":2,"y":0}', '{"x":0,"y":-1}', '{"x":0.5}', '{"x":null,"y":0}', '{"x":"0","y":0}']) {
    stored.set('here', wrong)
    assert.equal(make().getSnapshot(), LOWER_MIDDLE, wrong)
  }
})

test('each box has its own place, and its own one to begin with', (t) => {
  storage(t)
  new PlaceStore('here', LOWER_MIDDLE).put(elsewhere)
  assert.equal(new PlaceStore('there', LOWER_RIGHT).getSnapshot(), LOWER_RIGHT)
})

test('a box that is put back is at home again, and one the user has moved to the same place is not', (t) => {
  storage(t)
  const [store, there] = [new PlaceStore('here', LOWER_RIGHT), placeAt(9000, 0, room, closed, elsewhere)]
  assert.deepEqual(there, LOWER_RIGHT)
  store.put(there)
  assert.notEqual(store.getSnapshot(), store.home)
  assert.notEqual(new PlaceStore('here', LOWER_RIGHT).getSnapshot(), LOWER_RIGHT)
  store.put(store.home)
  assert.equal(new PlaceStore('here', LOWER_RIGHT).getSnapshot(), LOWER_RIGHT)
})

test('without storage the box can still be moved', () => {
  const store = new PlaceStore('here', LOWER_MIDDLE)
  store.put(elsewhere)
  assert.deepEqual(store.getSnapshot(), elsewhere)
})
