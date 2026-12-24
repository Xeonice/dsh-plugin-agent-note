/**
 * What an agent gets when the user says something about a note, and how the page takes comments in it apart again to
 * show them. It is plain Markdown, as any model reads it and every dsh shows it, with or without this plugin:
 *
 *     @/path/of/the/note.md
 *
 *     > 批注 k3 · heading
 *     > > the passage
 *     > - 我：what was said before
 *     >
 *     > what the user says now
 *
 *     > a passage the user asks about
 *     >
 *     > — heading
 *
 *     the user's sentence
 *
 *     （这篇笔记的标题是《…》。…）
 *
 *     （共 1 条批注。… note_comment …）
 *
 * The last line is there for comments only. A sentence alone stands right behind the name of the note.
 */
import { sentUpTo, type SentUpTo, type Thread } from '../shared.ts'
import { cut } from '../summary.ts'
import { enTalk, zhTalk, type TalkTranslate } from './talk-locales.ts'

/** An agent reads the note itself, so of a long passage it needs no more than to find it. */
const MAX_PASSAGE = 2000
/** What was said before a new message, from the end: enough to know what it is about. */
const MAX_EARLIER = 6
const MAX_EARLIER_TEXT = 600

/** How dsh writes a file in a message. Its own editor reads this, so a path it could not read is written as code instead. */
export function mentionOf(path: string): string {
  return /["\p{Cc}]/u.test(path) ? `\`${path}\`` : /\s/.test(path) ? `@"${path}"` : `@${path}`
}

/** Up to the punctuation of the sentence it is in. */
const MENTIONS = /(?<!\S)@(?:"([^"\n]+)"|(\S+?\.md))(?=[\s.,;:!?，。；：！？]|$)/g
/** Where the notes of the user are, with names that only say when they were started. */
const IN_LIBRARY = /[\\/]dsh-plugin-agent-note[\\/]notes[\\/].+\.md$/

/** The first note of the user's that a message names, from a place in it on. */
export function findMention(text: string, from: number): { readonly path: string; readonly start: number; readonly end: number } | undefined {
  const mentions = new RegExp(MENTIONS)
  mentions.lastIndex = from
  for (const { 0: { length }, 1: quoted, 2: plain, index } of text.matchAll(mentions)) {
    const path = quoted ?? plain!
    if (IN_LIBRARY.test(path)) return { path, start: index, end: index + length }
  }
  return undefined
}

export interface Outgoing {
  /** Absolute path of the note. */
  readonly path: string
  /** What the note is called, which its path does not say. Empty for one without text. */
  readonly title: string
  /** Those with something to send; what else there is does no harm. */
  readonly threads: readonly Thread[]
  /** Passages the user asks about. */
  readonly asked?: readonly Asked[]
  /** What the user says to all of it. May be empty. */
  readonly text: string
}

export function messageFor({ path, title, threads, asked = [], text }: Outgoing, t: TalkTranslate): string {
  const comments = threads.filter(thread => unsentOf(thread) !== '')
  const said = linesOf(text).join('\n').trim()
  const isAlone = comments.length === 0 && asked.length === 0
  return [
    isAlone ? `${mentionOf(path)} ${said}`.trimEnd() : mentionOf(path),
    ...comments.map(thread => commentText(thread, t)),
    ...asked.map(passage => linesOf(questionAbout(passage)).map(quoted).join('\n')),
    ...isAlone || said === '' ? [] : [said],
    ...title === '' ? [] : [t('send.title', { title: inert(oneLine(title)) })],
    ...comments.length === 0 ? [] : [t('send.closing', { count: comments.length })],
  ].join('\n\n')
}

/** A message, and what tells it from another one. When the user sends the same again, the note may be called something else by then. */
export function outboundFor(message: Outgoing, t: TalkTranslate): { readonly text: string; readonly same: string } {
  return { text: messageFor(message, t), same: messageFor({ ...message, title: '' }, t) }
}

/** Up to which message a conversation has the threads, once it got them as they are. */
export function lastOf(threads: readonly Thread[]): SentUpTo[] {
  return threads.map(({ id, messages }) => ({ id, at: messages.at(-1)!.at, index: messages.length - 1 }))
}

/** What the user has said in a thread that is still to be sent. */
function unsentOf(thread: Thread): string {
  return thread.messages.slice(sentUpTo(thread)).filter(({ by }) => by === 'user').map(({ text }) => text.trim()).join('\n\n')
}

function commentText(thread: Thread, t: TalkTranslate): string {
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

const quoted = (line: string): string => line.trim() === '' ? '>' : `> ${line}`
const linesOf = (text: string): string[] => text.split(/\r\n|[\n\r]/)
const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim()
const short = (text: string, length: number): string => text.length <= length ? text : `${cut(text, length).trimEnd()}…`
/** Quoted text with each `/name` as code: standing alone, dsh takes it for a skill the user calls. */
const inert = (text: string): string => text.replace(/(?<!\S)\/[a-z0-9]+(?:-[a-z0-9]+)*(?!\S)/g, '`$&`')

/** A comment as a message says it. */
export interface Told {
  readonly id: string
  /** What the comment is on: a heading, or that it is the whole note. */
  readonly place: string
  readonly passage?: string
  readonly text: string
}

export interface MessageParts {
  /** Of the note. */
  readonly path: string
  readonly comments: readonly Told[]
  /** Where the user's own sentence is. Without comments, the name of the note is in front of it. */
  readonly from: number
  readonly to: number
}

const MENTION = /^(?:@"([^"\n]+)"|@(\S+)|`([^\n]+)`)(?=\s)/
/** Any language the message was written in, which need not be the one the page has now. */
const HEAD = new RegExp(`^> (?:${zhTalk['send.comment']}|${enTalk['send.comment']}) ([\\w-]+) · (.+)$`)
/**
 * How a line for the agent is written, in any language and word for word: the user may write on behind it, and that is not
 * to be taken for a part of it. When the words are other ones some day, these are still in old messages.
 */
const written = (key: 'send.title' | 'send.closing', value: string): string =>
  `(?:${[zhTalk, enTalk].map(copy => copy[key].split(/\{\w+\}/).map(words => words.replace(/[().]/g, '\\$&')).join(value)).join('|')})`
/** Says how many comments there are, which is the only number in it. */
const CLOSING = new RegExp(`^${written('send.closing', '\\d+')}$`)
/** Says what the note is called. */
const TITLE = `\\n\\n${written('send.title', '.*?')}`
/** Before the closing line, or as the last line itself. */
const TITLE_AT_END = new RegExp(`${TITLE}$`)

/**
 * What says the title in any text, from a place in it on. It is not only at the end when the user has got a message back
 * into the field, where they see all of it, and has written on behind it.
 */
export function findTitle(text: string, from: number): { readonly start: number; readonly end: number } | undefined {
  const title = new RegExp(TITLE, 'g')
  title.lastIndex = from
  const found = title.exec(text)
  return found === null ? undefined : { start: found.index, end: title.lastIndex }
}

/** Take a message of `messageFor` apart. Undefined for any other text, also when only a sign is different. */
export function readMessage(message: string): MessageParts | undefined {
  const [mention, quotedPath, plainPath, codePath] = MENTION.exec(message) ?? []
  if (mention === undefined) return undefined
  const path = (quotedPath ?? plainPath ?? codePath)!
  const end = TITLE_AT_END.exec(message)?.index
  if (end !== undefined) return { path, comments: [], from: 0, to: end }
  const last = message.lastIndexOf('\n') + 1
  const count = CLOSING.test(message.slice(last)) ? Number(/\d+/.exec(message.slice(last))![0]) : 0
  if (count === 0 || !message.startsWith('\n\n', mention.length) || message.slice(last - 2, last) !== '\n\n') return undefined
  const comments: Told[] = []
  let from = mention.length + 2
  while (comments.length < count) {
    // An empty line ends a comment, as those in it have their sign. The user's own quote behind the last one stays theirs.
    const end = message.indexOf('\n\n', from)
    const comment = end === -1 ? undefined : readComment(message.slice(from, end).split('\n'))
    if (comment === undefined) return undefined
    comments.push(comment)
    from = end + 2
  }
  return { path, comments, from, to: Math.max(from, TITLE_AT_END.exec(message.slice(0, last - 2))?.index ?? last - 2) }
}

function readComment([head = '', ...lines]: readonly string[]): Told | undefined {
  const [, id, place] = HEAD.exec(head) ?? []
  const gap = lines.indexOf('>')
  if (id === undefined || place === undefined || gap === -1 || gap === lines.length - 1 || lines.some(line => !line.startsWith('>'))) return undefined
  const bare = (line: string): string => line.replace(/^> ?/, '')
  const passage = lines.slice(0, gap).map(bare).filter(line => line.startsWith('>')).map(bare).join('\n')
  return { id, place, ...passage === '' ? {} : { passage }, text: lines.slice(gap + 1).map(bare).join('\n') }
}

/** A passage the user asks about. */
export interface Asked {
  readonly passage: string
  /** The heading it is under. */
  readonly heading?: string
}

/** The same as a quote for the message field. It starts with the passage, as that is all the field has room to show. */
export function questionAbout({ passage, heading }: Asked): string {
  const place = oneLine(heading ?? '')
  return inert(`${short(linesOf(passage).join('\n').trim(), MAX_PASSAGE)}${place === '' ? '' : `\n\n— ${place}`}`)
}
