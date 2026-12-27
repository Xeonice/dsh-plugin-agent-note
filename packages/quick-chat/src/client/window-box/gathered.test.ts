/** What the user gathers for the next message: what comes by itself, what goes, and what is left after a reload. */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import type { InFront, Piece } from '../looking-at/piece.ts'
import { GatheredStore, idOf, type Opening, type Thing } from './gathered.ts'

const kept = new Map<string, string>()
Object.assign(globalThis, { sessionStorage: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value) } } })
beforeEach(() => { kept.clear() })

const file = (path: string): InFront => ({ kind: 'file', path, address: `dsh-resource://file${path}` })
const site: InFront = { kind: 'site', url: 'https://example.com/a' }
const pieceOf = (path: string, text: string): Thing => ({ kind: 'piece', piece: { origin: { kind: 'file', path, address: `dsh-resource://file${path}` }, text, where: { kind: 'lines', from: 1, to: 2 } } })
const opening = (more: Partial<Opening> = {}): Opening => ({ session: undefined, hasMore: false, hasText: false, ...more })
const ids = (store: GatheredStore): string[] => store.getSnapshot().things.map(idOf)

test('what is in front of the user comes along when the box is opened with nothing in it', () => {
  const store = new GatheredStore()
  store.open(undefined, opening())
  assert.deepEqual(ids(store), [])
  store.open(file('/a.ts'), opening())
  assert.deepEqual(ids(store), ['file:/a.ts'])
  // It is not exchanged for what the user looks at next.
  store.open(file('/b.ts'), opening())
  assert.deepEqual(ids(store), ['file:/a.ts'])
})

test('what has come by itself goes again when the user puts the box away without a word, and comes anew', () => {
  const nothing = { hasMore: false, hasText: false }
  const store = new GatheredStore()
  store.open(file('/a.ts'), opening())
  for (const begun of [{ ...nothing, hasText: true }, { ...nothing, hasMore: true }]) store.close(begun)
  assert.deepEqual(ids(store), ['file:/a.ts'])
  // The page was loaded again while the box was open.
  const next = new GatheredStore()
  next.close(nothing)
  assert.deepEqual(ids(next), [])
  next.open(file('/b.ts'), opening())
  assert.deepEqual(ids(next), ['file:/b.ts'])
  // Also in a conversation, where each file comes once.
  next.sent(next.getSnapshot().things, 's')
  for (const _ of [1, 2]) {
    next.open(file('/c.ts'), opening({ session: 's' }))
    assert.deepEqual(ids(next), ['file:/c.ts'])
    next.close(nothing)
  }
})

test('what the user has added stays when they put the box away', () => {
  const nothing = { hasMore: false, hasText: false }
  const store = new GatheredStore()
  store.open(file('/a.ts'), opening())
  store.add(pieceOf('/b.ts', 'x'))
  store.close(nothing)
  assert.equal(ids(store).length, 2)
  // The same file, once they want it themselves.
  kept.clear()
  const other = new GatheredStore()
  other.open(file('/a.ts'), opening())
  other.drop('file:/a.ts')
  other.add(file('/a.ts'))
  other.close(nothing)
  assert.deepEqual(ids(other), ['file:/a.ts'])
})

test('a piece of what has come by itself takes the place of that, and not of what the user has added', () => {
  const store = new GatheredStore()
  store.open(file('/a.ts'), opening())
  const piece = store.add(pieceOf('/a.ts', 'x'))
  assert.deepEqual(ids(store), [piece])
  store.add(file('/a.ts'))
  const other = store.add(pieceOf('/a.ts', 'y'))
  assert.deepEqual(ids(store), [piece, 'file:/a.ts', other])
})

test('what is in the box goes by what is in front of the user until they begin something', () => {
  const follow = (store: GatheredStore, path: string, more: Partial<Opening> = {}): string[] => {
    store.follow(file(path), opening(more))
    return ids(store)
  }
  const store = new GatheredStore()
  assert.deepEqual([follow(store, '/a.ts'), follow(store, '/b.ts')], [['file:/a.ts'], ['file:/b.ts']])
  // They have written something, or added something from elsewhere.
  for (const more of [{ hasText: true }, { hasMore: true }]) assert.deepEqual(follow(store, '/c.ts', more), ['file:/b.ts'])
  assert.deepEqual(follow(store, '/c.ts'), ['file:/c.ts'])
  store.add(site)
  assert.deepEqual(follow(store, '/d.ts'), ['file:/c.ts', idOf(site)])
})

test('what the user has taken out is not followed by the next one until they begin anew', () => {
  const store = new GatheredStore()
  store.follow(file('/a.ts'), opening())
  store.drop('file:/a.ts')
  store.follow(file('/b.ts'), opening())
  assert.deepEqual(ids(store), [])
  // They have sent something, or put the box away.
  for (const begin of [() => { store.sent([], 's') }, () => { store.close({ hasMore: false, hasText: false }) }]) {
    begin()
    store.follow(file('/b.ts'), opening())
    assert.deepEqual(ids(store), ['file:/b.ts'])
    store.drop('file:/b.ts')
  }
})

test('nothing comes by itself where there is something already', () => {
  const store = new GatheredStore()
  store.open(file('/a.ts'), opening({ hasMore: true }))
  assert.deepEqual(ids(store), [])
  store.add(pieceOf('/a.ts', 'x'))
  store.open(file('/a.ts'), opening())
  assert.equal(ids(store).length, 1)
})

test('what the user has taken out does not come back while they write, but does when they start over', () => {
  const store = new GatheredStore()
  store.open(file('/a.ts'), opening())
  store.drop('file:/a.ts')
  store.open(file('/a.ts'), opening({ hasText: true }))
  assert.deepEqual(ids(store), [])
  store.open(file('/a.ts'), opening())
  assert.deepEqual(ids(store), ['file:/a.ts'])
})

test('a conversation gets the same file by itself only once, and other files too', () => {
  const store = new GatheredStore()
  const sendAll = (session: string): void => { store.sent(store.getSnapshot().things, session) }
  store.open(file('/a.ts'), opening())
  sendAll('s')
  store.open(file('/a.ts'), opening({ session: 's' }))
  assert.deepEqual(ids(store), [])
  store.open(file('/b.ts'), opening({ session: 's' }))
  assert.deepEqual(ids(store), ['file:/b.ts'])
  sendAll('s')
  // It knows of the file a piece was from.
  store.add(pieceOf('/c.ts', 'x'))
  sendAll('s')
  for (const path of ['/a.ts', '/b.ts', '/c.ts']) store.open(file(path), opening({ session: 's' }))
  assert.deepEqual(ids(store), [])
  // Another one does not.
  store.open(file('/a.ts'), opening({ session: 'other' }))
  assert.deepEqual(ids(store), ['file:/a.ts'])
  store.drop('file:/a.ts')
  store.open(file('/b.ts'), opening())
  assert.deepEqual(ids(store), ['file:/b.ts'])
})

test('what is gathered stays in its order, and the same is not there twice', () => {
  const store = new GatheredStore()
  store.add(site)
  const id = store.add(pieceOf('/a.ts', 'x'))
  store.add(pieceOf('/a.ts', 'y'))
  assert.equal(store.add(pieceOf('/a.ts', 'x')), id)
  assert.equal(ids(store).length, 3)
  assert.deepEqual([ids(store)[0], ids(store)[1]], ['site:https://example.com/a', id])
})

test('a message takes along what was in it, and what was added since stays', () => {
  const store = new GatheredStore()
  store.add(file('/a.ts'))
  const { things } = store.getSnapshot()
  store.add(site)
  store.sent(things, 's')
  assert.deepEqual(store.getSnapshot().things, [site])
})

test('a long piece is cut, and has no empty lines around it', () => {
  const store = new GatheredStore()
  store.add(pieceOf('/a.ts', '\n  indented\nlast\n\n'))
  store.add(pieceOf('/a.ts', 'x'.repeat(5000)))
  const [first, long] = store.getSnapshot().things.map(thing => thing.kind === 'piece' ? thing.piece.text : '')
  assert.equal(first, '  indented\nlast')
  assert.equal(long, `${'x'.repeat(2000)}…`)
})

test('all of it is still there after a reload, also what does not come by itself any more', () => {
  const pieces: readonly Piece[] = [
    { origin: { kind: 'file', path: '/a.pdf', address: 'a' }, text: 'x', where: { kind: 'pages', from: 1, to: 2 } },
    { origin: { kind: 'file', path: '/a.xlsx', address: 'a' }, text: 'x', where: { kind: 'cells', sheet: 'Sheet1', range: 'A2:C5' } },
    { origin: { kind: 'file', path: '/a.md', address: 'a' }, text: 'x', where: { kind: 'heading', heading: 'Plan' } },
    { origin: { kind: 'file', path: '/a.md', address: 'a' }, text: 'x', where: { kind: 'lines', from: 1, to: 2, isAbout: true } },
    { origin: { kind: 'conversation', session: 's', title: 'Talk' }, text: 'x' },
    { origin: { kind: 'other', title: 'zsh' }, text: 'x' },
  ]
  const store = new GatheredStore()
  store.open(file('/a.ts'), opening())
  store.sent(store.getSnapshot().things, 's')
  for (const thing of [file('/b.ts'), site, ...pieces.map((piece): Thing => ({ kind: 'piece', piece }))]) store.add(thing)
  assert.deepEqual(new GatheredStore().getSnapshot(), store.getSnapshot())
})

test('what the browser has from another version is left out where it cannot be read', () => {
  const read = (value: unknown): GatheredStore => {
    kept.set('agent-notes.gathered', JSON.stringify(value))
    return new GatheredStore()
  }
  const nothing = { things: [], own: undefined, had: { session: undefined, wholes: [] } }
  for (const value of [null, 5, {}, [['things', 3], ['had', 'x']], [['things', [null, { kind: 'file', path: 4, address: 'a' }, { kind: 'piece', piece: { origin: { kind: 'planet' }, text: 'x' } }]]]]) {
    assert.deepEqual(read(value).getSnapshot(), nothing)
  }
  const origin = { kind: 'other', title: 'zsh' }
  const store = read([['things', [{ kind: 'piece', piece: { origin, text: 'x', where: { kind: 'lines', from: '1', to: 2 } } }]], ['own', 5], ['had', { session: 's', wholes: ['file:/a', 4] }]])
  assert.deepEqual(store.getSnapshot(), { things: [{ kind: 'piece', piece: { origin, text: 'x' } }], own: undefined, had: { session: 's', wholes: ['file:/a'] } })
})
