/** The words of the editor. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { en, zh, type EditorKey } from './locales.ts'

test('both languages say everything, with the same blanks', () => {
  const blanks = (text: string): string => [...text.matchAll(/\{\w+\}/g)].map(match => match[0]).sort().join()
  for (const [key, text] of Object.entries(zh)) assert.equal(blanks(en[key as EditorKey]), blanks(text), key)
})
