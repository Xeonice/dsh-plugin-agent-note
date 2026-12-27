/** What dsh has as read once the user has read it in the box. */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { Store } from '../../../../md-comments/src/shared-with-plugins/client/store.ts'
import type { Talk } from '../sending/conversations.ts'
import { readAlong } from './read-along.ts'

class Changing<T> extends Store<T> {
  override set(value: T): void { super.set(value) }
}

const page = Object.assign(new EventTarget(), { visibilityState: 'visible', isInFront: true, hasFocus: () => page.isInFront })
Object.defineProperties(globalThis, { document: { configurable: true, value: page }, window: { configurable: true, value: new EventTarget() } })
beforeEach(() => { page.isInFront = true })

type Sessions = ReturnType<Talk['sessions']['getSnapshot']>

/** A conversation as dsh has it. */
function conversation({ running = false, completionUnread = false } = {}) {
  const sessions = new Changing({ byId: { x: { running } } } as unknown as Sessions)
  const unread = new Changing<ReadonlyMap<string, { readonly completionUnread: boolean }>>(new Map([['x', { completionUnread }]]))
  const mark = (completionUnread: boolean): void => { unread.set(new Map([['x', { completionUnread }]])) }
  return {
    talk: { sessions, unread: Object.assign(unread, { mark: async () => {} }), read: () => { mark(false) } } satisfies Pick<Talk, 'sessions' | 'unread' | 'read'>,
    mark,
    run: (running: boolean) => { sessions.set({ byId: { x: { running } } } as unknown as Sessions) },
    isUnread: () => unread.getSnapshot().get('x')!.completionUnread,
  }
}

test('what the user opens the box for is read, and so is each answer that comes while it is open', () => {
  const it = conversation({ completionUnread: true })
  const stop = readAlong(it.talk, 'x')
  assert.equal(it.isUnread(), false)
  it.run(true)
  it.run(false)
  // dsh can say so a little later.
  it.mark(true)
  assert.equal(it.isUnread(), false)
  stop()
  it.run(true)
  it.mark(true)
  it.run(false)
  assert.equal(it.isUnread(), true, 'the box is gone')
})

test('an answer that comes while the user is somewhere else is read once they are back', () => {
  const it = conversation({ running: true })
  readAlong(it.talk, 'x')
  page.isInFront = false
  it.run(false)
  it.mark(true)
  assert.equal(it.isUnread(), true)
  page.isInFront = true
  window.dispatchEvent(new Event('focus'))
  assert.equal(it.isUnread(), false)
})

test('what the user marks as unread themselves stays that while the box is open', () => {
  const it = conversation()
  readAlong(it.talk, 'x')
  it.mark(true)
  assert.equal(it.isUnread(), true)
  window.dispatchEvent(new Event('focus'))
  assert.equal(it.isUnread(), true)
})
