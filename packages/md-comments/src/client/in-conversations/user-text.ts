/** A message with comments that the user has sent is shown as what it is, and not with all that is in it for the agent. */
import type { UserTextRule } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { readMessage } from '../sending/file-message.ts'
import type { Told } from '../../shared-with-plugins/client/message.ts'

declare module '@deepseek-ai/dsh-client-ui-conversation/client' {
  interface UserTextDataMap {
    mdComments: { readonly path: string; readonly comments: readonly Told[] }
  }
}

export const sentComments: UserTextRule<'mdComments'> = {
  id: 'mdComments',
  // Before dsh's own rules, which would show each comment as a quote.
  order: -20,
  match(text, from) {
    const message = from === 0 ? readMessage(text) : undefined
    return message && { id: 'mdComments', start: 0, end: text.length, data: message }
  },
}
