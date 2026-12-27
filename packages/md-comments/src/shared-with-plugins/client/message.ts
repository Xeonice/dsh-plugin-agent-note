/**
 * How comments stand in a message to an agent. It is plain Markdown, as any model reads it and every dsh shows it, with or
 * without the plugin that wrote it:
 *
 *     @/path/of/the/file.md
 *
 *     > 批注 k3 · heading
 *     > > the passage
 *     > - 我：what was said before
 *     >
 *     > what the user says now
 *
 *     （共 1 条批注。…）
 *
 * The last line tells the agent what to do with them, and each plugin has its own. `both/message.ts` takes it apart again.
 */
import { cut } from '../both/lines.ts'
import { sentUpTo, type SentUpTo, type Thread } from '../both/threads.ts'
import type { MessageTranslate } from './words.ts'

export { written } from '../both/message.ts'

/** An agent reads the file itself, so of a long passage it needs no more than to find it. */
export const MAX_PASSAGE = 2000
/** What was said before a new message, from the end: enough to know what it is about. */
const MAX_EARLIER = 6
const MAX_EARLIER_TEXT = 600

/** How dsh writes a file in a message. Its own editor reads this, so a path it could not read is written as code instead. */
export function mentionOf(path: string): string {
  return /["\p{Cc}]/u.test(path) ? `\`${path}\`` : /\s/.test(path) ? `@"${path}"` : `@${path}`
}

/** Up to which message a conversation has the threads, once it got them as they are. */
export function lastOf(threads: readonly Thread[]): SentUpTo[] {
  return threads.map(({ id, messages }) => ({ id, at: messages.at(-1)!.at, index: messages.length - 1 }))
}

/** What the user has said in a thread that is still to be sent. */
export function unsentOf(thread: Thread): string {
  return thread.messages.slice(sentUpTo(thread)).filter(({ by }) => by === 'user').map(({ text }) => text.trim()).join('\n\n')
}

export function commentText(thread: Thread, t: MessageTranslate): string {
  const { id, passage, messages } = thread
  const earlier = messages.slice(0, sentUpTo(thread)).slice(-MAX_EARLIER).map(({ by, text, options }) => {
    const choices = options === undefined ? '' : t('send.options', { options: options.join(' / ') })
    return `- ${t(by === 'user' ? 'send.user' : 'send.agent', { text: inert(`${short(oneLine(text), MAX_EARLIER_TEXT)}${choices}`) })}`
  })
  return [
    `${t('send.comment')} ${id} · ${passage === undefined ? t('send.whole') : inert(oneLine(passage.heading ?? '') || short(oneLine(passage.exact), 40))}`,
    ...passage === undefined ? [] : linesOf(inert(short(passage.exact.replace(/^\s*\n|\s+$/g, ''), MAX_PASSAGE))).map(quoted),
    ...passage?.original === undefined ? [] : [`- ${t('send.original', { text: inert(short(oneLine(passage.original), MAX_EARLIER_TEXT)) })}`],
    ...earlier,
    // The first line without anything on it. All above is one line each, or a quote in the quote.
    '',
    ...linesOf(unsentOf(thread)),
  ].map(quoted).join('\n')
}

export const quoted = (line: string): string => line.trim() === '' ? '>' : `> ${line}`
export const linesOf = (text: string): string[] => text.split(/\r\n|[\n\r]/)
export const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim()
export const short = (text: string, length: number): string => text.length <= length ? text : `${cut(text, length).trimEnd()}…`
/** Quoted text with each `/name` as code: standing alone, dsh takes it for a skill the user calls. */
export const inert = (text: string): string => text.replace(/(?<!\S)\/[a-z0-9]+(?:-[a-z0-9]+)*(?!\S)/g, '`$&`')
