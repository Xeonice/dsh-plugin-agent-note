/** The one way a message goes out: what has to be done before, what is in it, and what becomes of that once a conversation has it. */
import { cut } from '../../../../md-comments/src/shared-with-plugins/both/lines.ts'
import type { Outbound, Talk, Target } from './conversations.ts'
import { talkFailure } from './failure.ts'
import type { SendingTranslate } from './words.ts'

/** What a conversation is called after the first message in it. */
const MOST_NAME = 24

/** A message, and what becomes of what is in it. */
export interface Parcel extends Outbound {
  /**
   * A conversation has it. Before its first `await`, take out what was in this message and nothing that was added since: the
   * page draws that at once with what the sender does. What takes longer follows, and the message is on its way until then.
   * The agent has it by now, so nothing is sent again when this fails. A `WordedError` is said as it is.
   */
  readonly onSent?: (session: string) => Promise<void>
}

/**
 * Puts a message together at the last moment. Starts at once, when the user has pressed send.
 * @param where - tells the id of what it is about by now. It can go elsewhere at any `await`.
 */
export type Pack = (where: () => string) => Promise<Parcel>

/**
 * The one way a message goes out. It says with `talk.sends` how far that is, does nothing while another one about the same is
 * on its way, and never throws.
 */
export async function deliver(talk: Pick<Talk, 'begin' | 'send' | 'finish'>, id: string, to: Target, pack: Pack, t: SendingTranslate): Promise<void> {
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

/** A name for a new conversation: the first line of what the user says, or something else when they say nothing. */
export function nameFrom(text: string, otherwise: string): string {
  const [line = ''] = text.trim().split(/\s*[\r\n]+\s*/)
  return line === '' ? otherwise : line.length > MOST_NAME ? `${cut(line, MOST_NAME)}…` : line
}
