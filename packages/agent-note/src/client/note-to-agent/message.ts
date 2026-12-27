/**
 * What an agent gets when the user says something about a note. It is plain Markdown, as any model reads it and every dsh
 * shows it, with or without this plugin:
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
 * The last line is there for comments only. A sentence alone stands right behind the name of the note. `both/message.ts`
 * takes it apart again.
 */
import { MAX_PASSAGE, commentText, inert, linesOf, mentionOf, oneLine, quoted, short, unsentOf } from '../../../../md-comments/src/shared-with-plugins/client/message.ts'
import type { Thread } from '../../both/contract.ts'
import type { TalkTranslate } from '../talk-locales.ts'

export { lastOf, mentionOf } from '../../../../md-comments/src/shared-with-plugins/client/message.ts'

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
