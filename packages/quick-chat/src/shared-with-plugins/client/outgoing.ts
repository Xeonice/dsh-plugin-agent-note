/** A message to a conversation, for whoever puts one together: where it goes, what is in it, and what becomes of that. */
import { cut } from '../../../../md-comments/src/shared-with-plugins/both/lines.ts'

/** Where a message goes: a conversation there is, or a new one in a workspace. */
export type Target = { readonly session: string } | { readonly workspace: string | undefined }

/** A picture as dsh takes it. */
export interface Picture {
  /** Stands for what is in it: the same as long as that is, and another one for anything else. It is what tells a message that is sent again. */
  readonly id: string
  readonly name: string
  readonly mediaType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'
  /** Base64. */
  readonly data: string
  /** The text says where it is as well, so a model that takes no pictures gets the message without it. */
  readonly isNamed?: true
}

/** A file of the user's that is only in the browser. dsh gives the agent a path to a copy of it. */
export interface AddedFile {
  /** As that of a picture. */
  readonly id: string
  readonly name: string
  readonly file: Blob
}

/** What goes to a conversation. */
export interface Outbound {
  readonly text: string
  /** What tells it from another message besides its pictures and files, if not all of its text does: some of that may be new when the user sends the same again. */
  readonly same?: string
  readonly pictures?: readonly Picture[]
  readonly files?: readonly AddedFile[]
  /** Title for the conversation if it is a new one. dsh would make one of the first words, which are a path. */
  readonly name: string
}

/** A message, and what becomes of what is in it. */
export interface Parcel extends Outbound {
  /**
   * A conversation has it. Before its first `await`, take out what was in this message and nothing that was added since: the
   * page draws that at once with what the sender does. What takes longer follows, and the message is on its way until then.
   * The agent has it by now, so nothing is sent again when this fails. A `WordedError` is said as it is.
   */
  readonly onSent?: (session: string) => Promise<void>
}

/**
 * Puts a message together at the last moment. Starts at once, when the user has pressed send.
 * @param where - tells the id of what it is about by now. It can go elsewhere at any `await`.
 */
export type Pack = (where: () => string) => Promise<Parcel>

/**
 * Something that has failed, with what the user is told about it: only who did it knows how to say that. Each plugin has a
 * class of its own by this name, so it is told by what is in it.
 */
export class WordedError extends Error {
  readonly isWorded = true
}

export const isWorded = (cause: unknown): cause is WordedError => cause instanceof Error && 'isWorded' in cause

/** What a conversation is called after the first message in it. */
const MOST_NAME = 24

/** A name for a new conversation: the first line of what the user says, or something else when they say nothing. */
export function nameFrom(text: string, otherwise: string): string {
  const [line = ''] = text.trim().split(/\s*[\r\n]+\s*/)
  return line === '' ? otherwise : line.length > MOST_NAME ? `${cut(line, MOST_NAME)}…` : line
}
