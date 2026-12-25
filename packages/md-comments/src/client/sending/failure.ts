/** Puts a failure into words, that of a message included. */
import { failureText, reasonText } from 'dsh-plugin-md-editor/client'
import { SendError } from './conversation.ts'
import type { Translate } from '../locales.ts'

export function sendFailure(cause: unknown, t: Translate): string {
  return cause instanceof SendError ? t(`send.error.${cause.reason}`, { error: reasonText(cause.cause, t) }) : failureText(cause, t)
}
