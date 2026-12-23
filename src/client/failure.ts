/** Puts a failure into words for the user. */
import { NoteConflictError } from './document.ts'
import { NoteApiError } from './io.ts'
import { en, type NoteKey, type Translate } from './locales.ts'

export function failureText(cause: unknown, t: Translate): string {
  const known = cause instanceof NoteConflictError ? 'error.conflict' : cause instanceof NoteApiError ? `error.${cause.code}` : ''
  return known in en ? t(known as NoteKey) : t('error.other', { error: cause instanceof Error ? cause.message : String(cause) })
}
