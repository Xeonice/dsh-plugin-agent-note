/** What is there again after a reload, and after the user has quit dsh. */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { Fields, draftFrom } from './fields.ts'
import { Lasting, recall, remember, textFrom } from './stored.ts'

const any = (value: unknown): unknown => value

const [tab, all] = [new Map<string, string>(), new Map<string, string>()]
let hasRoom = true
const storage = (kept: Map<string, string>, isFull = () => false) => ({
  configurable: true,
  value: {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (isFull()) throw new DOMException('full', 'QuotaExceededError')
      kept.set(key, value)
    },
  },
})
Object.defineProperties(globalThis, { sessionStorage: storage(tab), localStorage: storage(all, () => !hasRoom) })
beforeEach(() => {
  tab.clear()
  all.clear()
  hasRoom = true
})

test('what the user has written is there again after they have quit dsh', () => {
  const before = new Fields('fields')
  before.set('a', 'half a sen')
  before.set('b', 'another')
  before.delete('b')
  tab.clear()
  assert.deepEqual([...new Fields('fields')], [['a', 'half a sen']])
  // Sent, it does not come back.
  before.delete('a')
  tab.clear()
  assert.deepEqual([...new Fields('fields')], [])
})

test('a tab goes by its own, whatever another one does meanwhile', () => {
  remember('key', new Map([['mine', 1]]), true)
  const mine = new Map(tab)
  tab.clear()
  remember('key', new Map([['theirs', 2]]), true)
  tab.clear()
  for (const [key, value] of mine) tab.set(key, value)
  assert.deepEqual(recall('key', any, true), [['mine', 1]])
  // Also when there is nothing left in it.
  remember('key', new Map())
  assert.deepEqual(recall('key', any, true), [])
})

test('what is only for a reload does not outlive that', () => {
  remember('key', new Map([['a', 1]]))
  assert.deepEqual(recall('key', any), [['a', 1]])
  tab.clear()
  assert.deepEqual(recall('key', any, true), [])
  assert.equal(all.size, 0)
})

test('it is still there after a reload when there is no room for more', () => {
  hasRoom = false
  remember('key', new Map([['a', 1]]), true)
  assert.deepEqual(recall('key', any, true), [['a', 1]])
})

test('what was not written by this is nothing', () => {
  for (const text of ['{', '{}']) {
    all.set('key', text)
    assert.deepEqual(recall('key', any, true), [])
  }
})

test('of what another version has written, only what this one knows comes back, and the rest is not in the way', () => {
  all.set('key', JSON.stringify([1, ['a', 'text'], ['b', { from: 'later' }], [2, 'text'], null]))
  assert.deepEqual(recall('key', textFrom, true), [['a', 'text']])
})

test('the passage a comment was begun on is there again with what was written in it', () => {
  const passage = { exact: '429', prefix: 'on ', suffix: ' wait', at: 0.5 }
  const before = new Lasting('drafts', draftFrom)
  before.set('/a.md', { passage }).set('/whole.md', {}).set('/done.md', { passage })
  before.delete('/done.md')
  tab.clear()
  assert.deepEqual([...new Lasting('drafts', draftFrom)], [['/a.md', { passage }], ['/whole.md', {}]])
  // On nothing, it would be one on the whole file.
  assert.deepEqual([{ passage: { exact: 1 } }, null, 'x', undefined].map(draftFrom), [undefined, undefined, undefined, undefined])
})
