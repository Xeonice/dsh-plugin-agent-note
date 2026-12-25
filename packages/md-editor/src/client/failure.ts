/** Puts a failure into words for the user. */
import { ApiError } from './api.ts'
import { ConflictError } from './open-file/document.ts'
import type { EditorKey, Translate } from './locales.ts'

/** Why something failed, as a part of a sentence. */
export function reasonText(cause: unknown, t: Translate): string {
  return knownText(cause, t) ?? (cause instanceof Error ? cause.message : String(cause))
}

/** The same as a sentence of its own. */
export function failureText(cause: unknown, t: Translate): string {
  return knownText(cause, t) ?? t('error.other', { error: reasonText(cause, t) })
}

function knownText(cause: unknown, t: Translate): string | undefined {
  const key = cause instanceof ConflictError ? 'error.conflict' : cause instanceof ApiError ? `error.${cause.code}` : ''
  // dsh answers with the key itself when there is no copy for it.
  const text = t(key as EditorKey)
  return text === key ? undefined : text
}
