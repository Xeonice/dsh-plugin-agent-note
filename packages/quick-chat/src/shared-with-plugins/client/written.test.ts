/** What the user has written is kept with what stands for files in it, and never with those of another text. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { idIn } from './by-subject.ts'
import { forgetWritten, isEmpty, keepWritten, NOTHING, writtenIn, type Written } from './written.ts'

const written: Written = { text: 'see @a.ts', references: [{ source: 'reference', ref: '/w/a.ts', offset: 4, length: 5, label: 'a.ts', appearance: 'file', clipboardText: '@a.ts' }] }

function fields() {
  const kept = new Map<string, string>()
  return { kept, get: (id: string) => kept.get(id), keep: (id: string, text: string) => { if (text === '') kept.delete(id); else kept.set(id, text) }, delete: (id: string) => kept.delete(id) }
}

test('it is as it was, and all of it goes at once', () => {
  const store = fields()
  assert.deepEqual(writtenIn(store, '/a.md'), NOTHING)
  keepWritten(store, '/a.md', written)
  assert.deepEqual(writtenIn(store, '/a.md'), written)
  // Whatever is kept for something is found by its id.
  assert.deepEqual([...store.kept.keys()].map(idIn), ['/a.md', '/a.md'])
  keepWritten(store, '/a.md', { text: 'see', references: [] })
  assert.deepEqual([...store.kept.keys()], ['/a.md'])
  for (const forget of [() => { forgetWritten(store, '/a.md') }, () => { keepWritten(store, '/a.md', NOTHING) }]) {
    keepWritten(store, '/a.md', written)
    forget()
    assert.equal(store.kept.size, 0)
  }
})

test('without what stands for them being in the text, there are no files in it', () => {
  const store = fields()
  keepWritten(store, 'a', written)
  const [text, references] = [...store.kept.keys()]
  store.keep(text!, 'look at @a.ts')
  assert.deepEqual(writtenIn(store, 'a'), { text: 'look at @a.ts', references: [] })
  store.keep(text!, written.text)
  for (const broken of ['{', '5', '[null]', '[{"source":1}]']) {
    store.keep(references!, broken)
    assert.deepEqual(writtenIn(store, 'a'), { text: written.text, references: [] })
  }
})

test('blank lines are nothing the user has written', () => {
  assert.deepEqual([NOTHING, written, { ...NOTHING, text: ' \n' }].map(isEmpty), [true, false, true])
})
