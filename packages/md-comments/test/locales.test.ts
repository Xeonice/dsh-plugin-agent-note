/** Both languages of the page say the same, and speak of files. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { en, zh } from '../src/client/locales.ts'

const valuesIn = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map(([, name]) => name!).sort()

test('both languages have the same texts with the same values in them, and no text is empty', () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort())
  for (const key of Object.keys(zh) as (keyof typeof zh)[]) {
    assert.ok(zh[key].trim() !== '' && en[key].trim() !== '', key)
    assert.deepEqual(valuesIn(en[key]), valuesIn(zh[key]), key)
  }
})

test('nothing here is called a note', () => {
  for (const [key, text] of [...Object.entries(zh), ...Object.entries(en)]) assert.doesNotMatch(text, /笔记|\bnotes?\b/i, key)
})

test('in English there is a space between the two sentences about comments of another path', () => {
  for (const first of ['stray.gone', 'stray.replaced'] as const) assert.match(en[first] + en['stray.ask'], /^[^.]+\. Its /)
})
