/** What becomes of open files when the page goes away. */
import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { OpenDocuments } from './open-file/document.ts'
import { saveOnLeave } from './whole-page.ts'

const stored = new Map<string, string>()
let hasRoom = true
Object.defineProperties(globalThis, {
  window: { configurable: true, value: new EventTarget() },
  localStorage: {
    configurable: true,
    value: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (!hasRoom) throw new DOMException('full', 'QuotaExceededError')
        stored.set(key, value)
      },
      removeItem: (key: string) => { stored.delete(key) },
    },
  },
})
const files = new Map<string, string>()
let isHostThere = true
beforeEach(() => {
  stored.clear()
  files.clear()
  hasRoom = isHostThere = true
})

const opened = new Set<OpenDocuments>()
// Pages that are gone do not go on trying, as these would.
afterEach(async () => {
  isHostThere = true
  for (const documents of opened) documents.flushAll()
  opened.clear()
  await sleep(1)
})

/** A page on which these files are being edited. Its Host may stop before it does, as in the desktop app. */
function page(key?: string): { readonly documents: OpenDocuments; close(): void } {
  const ask = (): void => { if (!isHostThere) throw new Error('nobody answers') }
  const documents = new OpenDocuments(path => ({
    read: async () => { ask(); const text = files.get(path); return text === undefined ? undefined : { text, version: text } },
    write: async (text, version) => { ask(); if (files.get(path) !== version) return undefined; files.set(path, text); return text },
  }))
  opened.add(documents)
  const stop = saveOnLeave(documents, key)
  return { documents, close: () => { window.dispatchEvent(new Event('pagehide')); isHostThere = false; stop() } }
}

async function type(documents: OpenDocuments, path: string, text: string): Promise<void> {
  const document = documents.retain(path)
  await sleep(1)
  document.edit(text)
}

test('the last words are there again, although the Host was gone before the page', async () => {
  files.set('a.md', 'one')
  const first = page('key')
  await type(first.documents, 'a.md', 'one two')
  isHostThere = false
  first.close()
  await sleep(1)
  assert.equal(files.get('a.md'), 'one')
  isHostThere = true
  const second = page('key')
  await sleep(1)
  assert.equal(files.get('a.md'), 'one two')
  // Saved now, it does not come back over what is written later.
  files.set('a.md', 'three')
  second.close()
  isHostThere = true
  page('key')
  await sleep(1)
  assert.equal(files.get('a.md'), 'three')
})

test('two tabs that are closed both leave what they had', async () => {
  files.set('a.md', 'a').set('b.md', 'b')
  const tabs = [page('key'), page('key')]
  await type(tabs[0]!.documents, 'a.md', 'a a')
  await type(tabs[1]!.documents, 'b.md', 'b b')
  isHostThere = false
  for (const tab of tabs) tab.close()
  await sleep(1)
  isHostThere = true
  page('key')
  await sleep(1)
  assert.deepEqual([...files], [['a.md', 'a a'], ['b.md', 'b b']])
})

test('without room, or without a place to keep it, the page still closes', async () => {
  files.set('a.md', 'one')
  for (const key of ['key', undefined]) {
    hasRoom = isHostThere = true
    const { documents, close } = page(key)
    await type(documents, 'a.md', 'one two')
    hasRoom = isHostThere = false
    close()
    await sleep(1)
    assert.equal(stored.size, 0)
  }
})

test('what another version has kept is not in the way of what this one knows', async () => {
  files.set('a.md', 'one')
  const mine = ['a.md', { text: 'one two', base: { text: 'one', version: 'one' } }]
  for (const [text, comes] of [['{', false], ['{"a":1}', false], [JSON.stringify([null, 1, ['b.md'], ['b.md', { text: 1 }], ['b.md', { text: 'x', base: {} }], mine]), true]] as const) {
    stored.set('key', text)
    page('key')
    await sleep(1)
    assert.equal(files.get('a.md'), comes ? 'one two' : 'one')
  }
  assert.equal(files.has('b.md'), false)
})
