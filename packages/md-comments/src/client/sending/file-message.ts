/** The message that takes the comments on a file to an agent, and how the page knows it again to show it as what it is. */
import { closingLine, readCommented, type Commented } from '../../shared-with-plugins/both/message.ts'
import { commentText, mentionOf } from '../../shared-with-plugins/client/message.ts'
import type { Thread } from '../../shared-with-plugins/both/threads.ts'
import { en, zh, type Translate } from '../locales.ts'

/**
 * @param threads - those with something to send.
 * @param rest - what else the user has to say, in Markdown.
 */
export function messageFor(path: string, threads: readonly Thread[], t: Translate, rest = ''): string {
  const said = rest.trim()
  return [
    mentionOf(path),
    ...threads.map(thread => commentText(thread, t)),
    ...said === '' ? [] : [said],
    ...threads.length === 0 ? [] : [t('send.closing', { count: threads.length })],
  ].join('\n\n')
}

/** In either language, as the user may have changed theirs since. */
const CLOSING = closingLine([zh['send.closing'], en['send.closing']])

/**
 * Take a message of `messageFor` with comments apart: the user's own words are between `from` and `to`. Undefined for any
 * other text, also when the user has written on behind it.
 */
export const readMessage = (message: string): Commented | undefined => readCommented(message, CLOSING)

/** What the user calls a file, which is all there is room for where its name stands in a sentence. */
export const nameOf = (path: string): string => /[^\\/]*$/.exec(path)![0]
