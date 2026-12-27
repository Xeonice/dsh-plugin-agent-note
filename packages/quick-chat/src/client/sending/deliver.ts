/** The one way a message goes out: what has to be done before, what is in it, and what becomes of that once a conversation has it. */
import type { Pack, Target } from '../../shared-with-plugins/client/outgoing.ts'
import type { Talk } from './conversations.ts'
import { talkFailure } from './failure.ts'
import type { SendingTranslate } from './words.ts'

/**
 * The one way a message goes out. It says with `talk.sends` how far that is, does nothing while another one about the same is
 * on its way, and never throws.
 */
export async function deliver(talk: Pick<Talk, 'begin' | 'send' | 'finish'>, id: string, to: Target & { readonly blank?: string | undefined }, pack: Pack, t: SendingTranslate): Promise<void> {
  const sending = talk.begin(id)
  if (sending === undefined) return
  let failure: string | undefined
  try {
    const { onSent, ...message } = await pack(() => sending.id)
    const session = await talk.send(to, message)
    await onSent?.(session)
  } catch (cause: unknown) {
    failure = talkFailure(cause, t)
  } finally {
    talk.finish(sending, failure)
  }
}
