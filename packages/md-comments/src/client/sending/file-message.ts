/** The message that takes the comments on a file to an agent, and how the page knows it again to show it as what it is. */
import { closingLine, commentText, mentionOf, readCommented, type Told } from '../../shared-with-plugins/client/message.ts'
import type { Thread } from '../../shared-with-plugins/both/threads.ts'
import { en, zh, type Translate } from '../locales.ts'

/** @param threads - those with something to send. */
export function messageFor(path: string, threads: readonly Thread[], t: Translate): string {
  return [mentionOf(path), ...threads.map(thread => commentText(thread, t)), t('send.closing', { count: threads.length })].join('\n\n')
}

/** In either language, as the user may have changed theirs since. */
const CLOSING = closingLine([zh['send.closing'], en['send.closing']])

/** The comments in a message of `messageFor`. Undefined for any other text, also when the user has added something to it. */
export function readMessage(message: string): { readonly path: string; readonly comments: readonly Told[] } | undefined {
  const parts = readCommented(message, CLOSING)
  return parts === undefined || parts.from !== parts.to ? undefined : { path: parts.path, comments: parts.comments }
}

/** What the user calls a file, which is all there is room for where its name stands in a sentence. */
export const nameOf = (path: string): string => /[^\\/]*$/.exec(path)![0]
