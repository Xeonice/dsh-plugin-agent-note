/** Puts a failure into words, those of conversations included. */
import { failureText } from 'dsh-plugin-md-editor/client'
import type { Translate } from '../locales.ts'
import { TalkError } from './conversations.ts'

export function talkFailure(cause: unknown, t: Translate): string {
  return cause instanceof TalkError ? t(`send.error.${cause.reason}`) : failureText(cause, t)
}

/** Of a conversation the user wants to look at. There is no other one to choose instead. */
export function openFailure(cause: unknown, t: Translate): string {
  return cause instanceof TalkError && (cause.reason === 'missing' || cause.reason === 'archived') ? t(`open.error.${cause.reason}`) : talkFailure(cause, t)
}
