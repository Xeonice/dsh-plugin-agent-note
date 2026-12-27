/** When the box is there without the user asking for it, and when it goes again. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { InFront } from '../looking-at/piece.ts'
import { ByItself } from './by-itself.ts'
import { GatheredStore, idOf } from './gathered.ts'
import { PresenceStore } from './presence.ts'

type Tab = { readonly id: string; readonly thing: InFront | undefined }
const tabOf = (id: string): Tab => ({ id, thing: { kind: 'file', path: `/${id}`, address: id } })
const TERMINAL: Tab = { id: 'zsh', thing: undefined }

function beside() {
  const now: { tab?: Tab; isInUse: boolean; hasText: boolean } = { isInUse: false, hasText: false }
  const turned: string[] = []
  const [presence, gathered] = [new PresenceStore(), new GatheredStore()]
  const byItself = new ByItself({
    presence, gathered, tabNow: () => now.tab, begun: () => ({ session: undefined, hasMore: false, hasText: now.hasText }), isInUse: () => now.isInUse,
    turn: () => {
      turned.push(now.tab!.id)
      return undefined
    },
  })
  /** @returns what is in the box. Undefined when it is not there. */
  const look = (tab?: Tab): readonly string[] | undefined => {
    now.tab = tab!
    byItself.look()
    return presence.getSnapshot().isOpen ? gathered.getSnapshot().things.map(idOf) : undefined
  }
  return { now, turned, presence, gathered, byItself, look }
}

test('it is there beside a file, with that in it, and goes with the last one', () => {
  const { look, turned, presence } = beside()
  assert.equal(look(), undefined)
  assert.deepEqual([look(tabOf('a')), look(tabOf('b'))], [['file:/a'], ['file:/b']])
  assert.deepEqual([turned, presence.getSnapshot().isByItself], [['a'], true])
  assert.equal(look(), undefined)
})

test('it does not come for what is no file, and stays as it is when the user turns to that', () => {
  const { look } = beside()
  assert.equal(look(TERMINAL), undefined)
  look(tabOf('a'))
  assert.deepEqual(look(TERMINAL), ['file:/a'])
})

test('once the user has begun something, it stays, and goes by nothing else', () => {
  const { look, now } = beside()
  look(tabOf('a'))
  Object.assign(now, { hasText: true, isInUse: true })
  assert.deepEqual([look(tabOf('b')), look()], [['file:/a'], ['file:/a']])
})

test('a box that the user has opened does not go by itself', () => {
  const { look, presence } = beside()
  presence.open()
  assert.deepEqual(look(), [])
})

test('put away, it stays away beside that one until the user wants it back', () => {
  const { look, byItself } = beside()
  look(tabOf('a'))
  byItself.putAway()
  assert.equal(look(tabOf('a')), undefined)
  assert.notEqual(look(tabOf('b')), undefined)
  byItself.putAway()
  assert.deepEqual([look(tabOf('a')), look(tabOf('b'))], [undefined, undefined])
  byItself.welcome()
  assert.notEqual(look(tabOf('b')), undefined)
})
