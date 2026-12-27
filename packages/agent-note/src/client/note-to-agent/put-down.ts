/** Puts down beside a note what a conversation has got of it. */
import { WordedError } from '../../../../quick-chat/src/shared-with-plugins/client/outgoing.ts'
import type { TalkTranslate } from '../talk-locales.ts'

/** How often, and how far apart. The agent has it by then, and would get it again. */
const MOST_TRIES = 3
const RETRY_MS = 700

/**
 * @param put - one try, where the note is by then.
 * @param isLoss - whether the agent would get anything twice. If not, the user has no need to hear that it did not work out.
 */
export async function putDown(put: (path: string) => Promise<unknown>, where: () => string, isLoss: boolean, t: TalkTranslate, rest = () => new Promise<void>((resolve) => { setTimeout(resolve, RETRY_MS) })): Promise<void> {
  for (let tries = 1; ; tries += 1) {
    try {
      await put(where())
      return
    } catch {
      if (tries === MOST_TRIES && !isLoss) return
      if (tries === MOST_TRIES) throw new WordedError(t('send.unnoted'))
      await rest()
    }
  }
}
