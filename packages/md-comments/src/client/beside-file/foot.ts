/** What there is for the user to do with the comments on a file: the number on the button, and the line below the list. */
import { isUnsent, isWaiting, type Thread } from '../../shared-with-plugins/both/threads.ts'
import type { Translate } from '../locales.ts'
import { isWaitingQuestion } from '../../shared-with-plugins/client/placed.ts'

/** The number on the button. What an agent cannot go on without comes before all else that is open. */
export function countOf(threads: readonly Thread[]): { readonly count: number; readonly isToDecide: boolean } {
  const questions = threads.filter(isWaitingQuestion).length
  return questions > 0 ? { count: questions, isToDecide: true } : { count: openIn(threads), isToDecide: false }
}

export const openIn = (threads: readonly Thread[]): number => threads.filter(({ resolved }) => resolved !== true).length

/**
 * What is left to do once agents have answered. Undefined while there is something to send first, and while the user can
 * only wait.
 * @param ignored - those that agents have left without an answer, which the user can send once more.
 */
export function leftIn(threads: readonly Thread[], ignored: readonly string[], t: Translate): string | undefined {
  if (ignored.length > 0 || threads.some(isUnsent)) return undefined
  const questions = threads.filter(isWaitingQuestion).length
  const count = threads.filter(isWaiting).length - questions
  return questions > 0 && count > 0 ? t('foot.both', { questions, count })
    : questions > 0 ? t('foot.toDecide', { count: questions })
    : count > 0 ? t('foot.toRead', { count }) : undefined
}
