/** Hands a note to an agent: what goes with a message about it, how that is written, and what the box over it has to know. */
import type { ReactNode } from 'react'
import { isUnsent, type SentUpTo, type Thread } from '../../both/contract.ts'
import { rootOf } from '../library.ts'
import type { Enclosure, Kind, Subject } from '../../../../quick-chat/src/shared-with-plugins/client/subject.ts'
import { nameFrom, type Parcel } from '../../../../quick-chat/src/shared-with-plugins/client/outgoing.ts'
import type { TalkTranslate } from '../talk-locales.ts'
import { enclosed, type Enclosed } from './enclosed.ts'
import { oneLine } from '../../../../md-comments/src/shared-with-plugins/client/message.ts'
import { lastOf, outboundFor } from './message.ts'

/** A note there is something to say about. */
export interface NoteToSend {
  /** Where it is while the page is drawn. A message goes by where it is once that is sent. */
  readonly path: string
  /** Empty for one without text. */
  readonly title: string
  /** Comments that no conversation has got. */
  readonly threads: readonly Thread[]
  /** Save it. Throws a `WordedError` when that fails. */
  readonly prepare: () => Promise<void>
  /**
   * Put down which conversation has got something about it.
   * @param threads - with the last message of each that was sent.
   */
  readonly putDown: (session: string, threads: readonly SentUpTo[], where: () => string) => Promise<void>
}

/** What of a note goes to an agent. */
export interface Said {
  readonly threads: readonly Thread[]
  /** Whether the passages go along that the user asks about. */
  readonly hasQuotes: boolean
  readonly text: string
}

/** A message with comments and passages, and what becomes of them once a conversation has it. */
export async function packNote({ title, prepare, putDown }: NoteToSend, { threads, hasQuotes, text }: Said, where: () => string, t: TalkTranslate): Promise<Parcel> {
  await prepare()
  // Saving gives the passages as they are in the text by now. The comments are those the user has seen above the field.
  const quotes = hasQuotes ? enclosed.of(where()).quotes : []
  const called = title === '' ? t('chat.untitled') : title
  const asked = quotes.map(({ passage: { exact, heading } }) => ({ passage: exact, ...heading === undefined ? {} : { heading } }))
  return {
    ...outboundFor({ path: where(), title, threads, asked, text }, t),
    name: threads.length > 0 ? t('send.name', { title: called }) : nameFrom(text, t('box.name', { title: called })),
    onSent: async (session) => {
      enclosed.sent(where(), quotes)
      await putDown(session, lastOf(threads), where)
    },
  }
}

export interface NoteUnderBox extends NoteToSend, Enclosed {
  /** The conversation the user has written to about it last. */
  readonly session: string | undefined
  /** All of its comments. */
  readonly all: readonly Thread[]
  /** Undefined while it has no file, to keep that beside. */
  readonly onSession: Subject['onSession']
  /** Show a comment beside the text. */
  readonly onComment: (id: string) => void
  /** Show a passage the user asks about. */
  readonly onPoint: (id: string) => void
  readonly icons: { readonly comments: ReactNode; readonly quote: ReactNode }
}

export function subjectOf(note: NoteUnderBox, t: TalkTranslate): Subject {
  const { path, threads, quotes, without, session, all, onSession, onComment, onPoint, icons } = note
  const going = threads.filter(({ id }) => !without.includes(id))
  const comments: Kind = { id: 'comments', icon: icons.comments, all: count => t('chat.comments', { count }), isMarked: true }
  const pieces: Kind = { id: 'pieces', icon: icons.quote, all: count => t('box.pieces', { count }) }
  return {
    id: path,
    root: rootOf(path),
    last: session,
    askers: askersOf(all),
    enclosures: [
      ...quotes.map(({ id, passage: { exact, heading } }): Enclosure => ({
        id, kind: pieces, icon: icons.quote, label: oneLine(exact), title: exact, ...heading === undefined ? {} : { detail: oneLine(heading) }, isEnough: false,
        // Several can go at once, and each goes by what is left by then.
        onPress: () => { onPoint(id) }, onDrop: () => { enclosed.change(path, { quotes: enclosed.of(path).quotes.filter(quote => quote.id !== id) }) },
      })),
      ...going.map(({ id, messages, passage }): Enclosure => ({
        id, kind: comments, icon: icons.comments, label: oneLine(messages.at(-1)!.text), title: messages.at(-1)!.text, ...passage === undefined ? {} : { detail: oneLine(passage.exact) }, dropLabel: t('box.without'), isEnough: true,
        onPress: () => { onComment(id) }, onDrop: () => { enclosed.change(path, { without: [...enclosed.of(path).without, id] }) },
      })),
    ],
    invite: t('box.ask'),
    withoutTools: t('send.noTools'),
    onSession,
    pack: (text, where) => packNote(note, { threads: going, hasQuotes: true, text }, where, t),
  }
}

/** The conversations that wait beside a note for what the user says: first those the user has answered but not sent it to, then the latest. */
export function askersOf(threads: readonly Thread[]): string[] {
  const asked = threads.filter(thread => thread.messages[0]!.by === 'agent' || isUnsent(thread))
    .sort((a, b) => Number(isUnsent(b)) - Number(isUnsent(a)) || b.messages.at(-1)!.at - a.messages.at(-1)!.at)
  return [...new Set(asked.flatMap(({ sent }) => sent?.session ?? []))]
}
