/** Which parts of a message the user has sent the page shows in another way: the names of notes, and what this plugin wrote around the user's sentence. */
import type { UserTextRule } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { Told } from '../../../../md-comments/src/shared-with-plugins/both/message.ts'
import { findTitle, readMessage } from '../../both/message.ts'
import { findMention } from '../note-to-agent/message.ts'

declare module '@deepseek-ai/dsh-client-ui-conversation/client' {
  interface UserTextDataMap {
    /** `gap`: a message starts with it, and this is what is there before the rest. */
    agentNoteName: { readonly path: string; readonly gap?: string }
    /** What only an agent needs to see. The comments are at the end of it, if there are any. */
    agentNote: { readonly comments: readonly Told[]; readonly path?: string; readonly isAlone?: boolean }
  }
}

export const noteNames: UserTextRule<'agentNoteName'> = {
  id: 'agentNoteName',
  // Before dsh's own rule for files.
  order: 20,
  match(text, from) {
    const found = findMention(text, from)
    if (found === undefined) return undefined
    const { path, start, end } = found
    const gap = start === 0 ? /^\s+(?=\S)/.exec(text.slice(end, readMessage(text)?.to ?? findTitle(text, end)?.start))?.[0] : undefined
    return { id: 'agentNoteName', start, end: end + (gap?.length ?? 0), data: { path, ...gap === undefined ? {} : { gap } } }
  },
}

export const sentComments: UserTextRule<'agentNote'> = {
  id: 'agentNote',
  // Before dsh's own rules, which would show each comment as a quote.
  order: -20,
  match(text, from) {
    const parts = readMessage(text)
    if (from === 0 && parts !== undefined && parts.from > 0) return { id: 'agentNote', start: 0, end: parts.from, data: { path: parts.path, comments: [] } }
    // The user's own words may have that of an earlier message in them.
    const title = findTitle(text, from)
    if (title !== undefined && (parts === undefined || title.start < parts.to)) return { id: 'agentNote', ...title, data: { comments: [] } }
    if (parts === undefined) return undefined
    const { path, comments, from: start, to } = parts
    return from <= to ? { id: 'agentNote', start: to, end: text.length, data: { path, comments, isAlone: start === to } } : undefined
  },
}
