/** Puts into words why a message did not get there, or a conversation cannot be shown. */
import { isWorded } from '../../shared-with-plugins/client/outgoing.ts'
import { TalkError } from './conversations.ts'
import type { SendingTranslate } from './words.ts'

export function talkFailure(cause: unknown, t: SendingTranslate): string {
  return isWorded(cause) ? cause.message
    : cause instanceof TalkError ? t(`send.error.${cause.reason}`)
    : t('send.failed', { error: reasonOf(cause) })
}

/** Of a conversation the user wants to look at. There is no other one to choose instead. */
export function openFailure(cause: unknown, t: SendingTranslate): string {
  return cause instanceof TalkError && (cause.reason === 'missing' || cause.reason === 'archived') ? t(`open.error.${cause.reason}`) : talkFailure(cause, t)
}

/** As a part of a sentence, in the words of whatever has failed. */
export const reasonOf = (cause: unknown): string => cause instanceof Error ? cause.message : String(cause)
