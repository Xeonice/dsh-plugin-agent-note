/**
 * How comments stand in a message to an agent, and how the page takes them out again to show them. It is plain Markdown,
 * as any model reads it and every dsh shows it, with or without the plugin that wrote it:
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
 * The last line tells the agent what to do with them, and each plugin has its own.
 */
import { cut } from '../both/lines.ts'
import { sentUpTo, type SentUpTo, type Thread } from '../both/threads.ts'
import { enMessage, zhMessage, type MessageTranslate } from './words.ts'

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

/** A comment as a message says it. */
export interface Told {
  readonly id: string
  /** What the comment is on: a heading, or that it is all of the file. */
  readonly place: string
  readonly passage?: string
  readonly text: string
}

const MENTION = /^(?:@"([^"\n]+)"|@(\S+)|`([^\n]+)`)(?=\s)/

/** The file a message starts with, and where the name of it ends. */
export function readMention(message: string): { readonly path: string; readonly end: number } | undefined {
  const [mention, quotedPath, plainPath, codePath] = MENTION.exec(message) ?? []
  return mention === undefined ? undefined : { path: (quotedPath ?? plainPath ?? codePath)!, end: mention.length }
}

/**
 * How a line for the agent is written, in any language and word for word: the user may write on behind it, and that is not
 * to be taken for a part of it. When the words are other ones some day, these are still in old messages.
 * @param copies - the line in each language.
 * @param value - what may stand where these have a value.
 */
export const written = (copies: readonly string[], value: string): string =>
  `(?:${copies.map(copy => copy.split(/\{\w+\}/).map(words => words.replace(/[().]/g, '\\$&')).join(value)).join('|')})`

/** The last line of a message with comments, which says how many there are. That is the only number in it. */
export const closingLine = (copies: readonly string[]): RegExp => new RegExp(`^${written(copies, '\\d+')}$`)

export interface Commented {
  readonly path: string
  readonly comments: readonly Told[]
  /** What stands between the comments and the last line. */
  readonly from: number
  readonly to: number
}

/**
 * The comments in a message. Undefined for any other text, also when only a sign is different.
 * @param closing - the last line, as `closingLine` has it.
 */
export function readCommented(message: string, closing: RegExp): Commented | undefined {
  const mention = readMention(message)
  if (mention === undefined) return undefined
  const last = message.lastIndexOf('\n') + 1
  const count = closing.test(message.slice(last)) ? Number(/\d+/.exec(message.slice(last))![0]) : 0
  if (count === 0 || !message.startsWith('\n\n', mention.end) || message.slice(last - 2, last) !== '\n\n') return undefined
  const comments: Told[] = []
  let from = mention.end + 2
  while (comments.length < count) {
    // An empty line ends a comment, as those in it have their sign. The user's own quote behind the last one stays theirs.
    const end = message.indexOf('\n\n', from)
    const comment = end === -1 ? undefined : readComment(message.slice(from, end).split('\n'))
    if (comment === undefined) return undefined
    comments.push(comment)
    from = end + 2
  }
  return { path: mention.path, comments, from, to: Math.max(from, last - 2) }
}

/** Any language the message was written in, which need not be the one the page has now. */
const HEAD = new RegExp(`^> (?:${zhMessage['send.comment']}|${enMessage['send.comment']}) ([\\w-]+) · (.+)$`)

function readComment([head = '', ...lines]: readonly string[]): Told | undefined {
  const [, id, place] = HEAD.exec(head) ?? []
  const gap = lines.indexOf('>')
  if (id === undefined || place === undefined || gap === -1 || gap === lines.length - 1 || lines.some(line => !line.startsWith('>'))) return undefined
  const bare = (line: string): string => line.replace(/^> ?/, '')
  const passage = lines.slice(0, gap).map(bare).filter(line => line.startsWith('>')).map(bare).join('\n')
  return { id, place, ...passage === '' ? {} : { passage }, text: lines.slice(gap + 1).map(bare).join('\n') }
}
