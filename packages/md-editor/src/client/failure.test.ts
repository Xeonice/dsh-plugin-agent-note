/** What the page says when something was refused. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApiError } from './api.ts'
import { failureText, reasonText } from './failure.ts'
import { en, type Translate } from './locales.ts'
import { ConflictError } from './open-file/document.ts'

test('a refusal is put into words, and what has no words of its own is quoted', () => {
  // Like dsh's: the key itself when there is no copy for it.
  const t: Translate = (key, params = {}) => (en[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) => String(params[name]))
  assert.equal(failureText(new ConflictError(), t), en['error.conflict'])
  assert.equal(reasonText(new ApiError(413, 'FS_TOO_LARGE', 'raw'), t), en['error.FS_TOO_LARGE'])
  assert.equal(reasonText(new ApiError(500, '', 'raw'), t), 'raw')
  assert.equal(failureText(new ApiError(500, 'INTERNAL', 'raw'), t), 'That did not work: raw')
  assert.equal(failureText('offline', t), 'That did not work: offline')
})
