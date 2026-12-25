/** A message with comments that the user has sent is shown as what it is, and not with all that is in it for the agent. */
import type { UserTextRule } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { readMessage } from '../sending/file-message.ts'
import type { Told } from '../../shared-with-plugins/client/message.ts'

declare module '@deepseek-ai/dsh-client-ui-conversation/client' {
  interface UserTextDataMap {
    /** What only an agent needs to see. The comments are at the end of it, behind the user's own words if there are any. */
    mdComments: { readonly path: string; readonly comments: readonly Told[]; readonly isAlone: boolean }
  }
}

export const sentComments: UserTextRule<'mdComments'> = {
  id: 'mdComments',
  // Before dsh's own rules, which would show each comment as a quote.
  order: -20,
  match(text, from) {
    const parts = readMessage(text)
    if (parts === undefined) return undefined
    const { path, comments, from: start, to } = parts
    const isAlone = start === to
    // The user's own words stand in the middle of it, and are left to dsh.
    if (from === 0) return { id: 'mdComments', start: 0, end: isAlone ? text.length : start, data: { path, comments: isAlone ? comments : [], isAlone } }
    return !isAlone && from <= to ? { id: 'mdComments', start: to, end: text.length, data: { path, comments, isAlone } } : undefined
  },
}
