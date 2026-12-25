/** The words of the notes page. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { zh as editor } from '../../../md-editor/src/client/locales.ts'
import { en, zh } from './locales.ts'

test('what is said of a note instead of a file is something the editor says', () => {
  const said = Object.keys(zh).filter(key => key in editor)
  assert.deepEqual(said, ['file.missing', 'error.FS_TOO_LARGE', 'error.FS_NOT_TEXT', 'error.conflict', 'save.conflict', 'editor.label', 'editor.hint'])
})

test('both languages say everything, with the same blanks', () => {
  const blanks = (text: string): string => [...text.matchAll(/\{\w+\}/g)].map(match => match[0]).sort().join()
  for (const [key, text] of Object.entries(zh)) assert.equal(blanks(en[key as keyof typeof en]), blanks(text), key)
})
