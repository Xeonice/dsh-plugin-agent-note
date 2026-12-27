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
import {
  MAX_PASSAGE, closingLine, commentText, inert, linesOf, mentionOf, oneLine, quoted, readCommented, readMention, short, unsentOf, written, type Told,
} from '../../../../md-comments/src/shared-with-plugins/client/message.ts'
import type { Thread } from '../../both/contract.ts'
import { enTalk, zhTalk, type TalkTranslate } from '../talk-locales.ts'

export { lastOf, mentionOf, type Told } from '../../../../md-comments/src/shared-with-plugins/client/message.ts'

/** Up to the punctuation of the sentence it is in. */
const MENTIONS = /(?<!\S)@(?:"([^"\n]+)"|(\S+?\.md))(?=[\s.,;:!?，。；：！？]|$)/g
/** Where the notes of the user are, with names that only say when they were started. */
const IN_LIBRARY = /[\\/]dsh-plugin-agent-note[\\/]notes[\\/].+\.md$/
export const isNotePath = (path: string): boolean => IN_LIBRARY.test(path)

/** The first note of the user's that a message names, from a place in it on. */
export function findMention(text: string, from: number): { readonly path: string; readonly start: number; readonly end: number } | undefined {
  const mentions = new RegExp(MENTIONS)
  mentions.lastIndex = from
  for (const { 0: { length }, 1: quoted, 2: plain, index } of text.matchAll(mentions)) {
    const path = quoted ?? plain!
    if (isNotePath(path)) return { path, start: index, end: index + length }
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

export interface MessageParts {
  /** Of the note. */
  readonly path: string
  readonly comments: readonly Told[]
  /** Where the user's own sentence is. Without comments, the name of the note is in front of it. */
  readonly from: number
  readonly to: number
}

/** Says how many comments there are, which is the only number in it. */
const CLOSING = closingLine([zhTalk['send.closing'], enTalk['send.closing']])
/** Says what the note is called. */
const TITLE = `\\n\\n${written([zhTalk['send.title'], enTalk['send.title']], '.*?')}`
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
  const mention = readMention(message)
  const end = TITLE_AT_END.exec(message)?.index
  if (mention !== undefined && end !== undefined) return { path: mention.path, comments: [], from: 0, to: end }
  const parts = readCommented(message, CLOSING)
  return parts === undefined ? undefined : { ...parts, to: Math.max(parts.from, TITLE_AT_END.exec(message.slice(0, parts.to))?.index ?? parts.to) }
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
