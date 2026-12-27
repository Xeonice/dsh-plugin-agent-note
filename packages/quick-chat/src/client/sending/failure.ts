/** Puts into words why a message did not get there, or a conversation cannot be shown. */
import { TalkError } from './conversations.ts'
import type { SendingTranslate } from './words.ts'

/** Something that has failed, with what the user is told about it: only who did it knows how to say that. */
export class WordedError extends Error {}

export function talkFailure(cause: unknown, t: SendingTranslate): string {
  return cause instanceof WordedError ? cause.message
    : cause instanceof TalkError ? t(`send.error.${cause.reason}`)
    : t('send.failed', { error: reasonOf(cause) })
}

/** Of a conversation the user wants to look at. There is no other one to choose instead. */
export function openFailure(cause: unknown, t: SendingTranslate): string {
  return cause instanceof TalkError && (cause.reason === 'missing' || cause.reason === 'archived') ? t(`open.error.${cause.reason}`) : talkFailure(cause, t)
}

/** As a part of a sentence, in the words of whatever has failed. */
export const reasonOf = (cause: unknown): string => cause instanceof Error ? cause.message : String(cause)
