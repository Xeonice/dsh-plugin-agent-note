/** Rules both halves agree on: where notes live, what they may be called, and what crosses the API. */
import type { Anchor } from '../packages/md-editor/src/client/editor/passages.ts'

/** Agents keep their notes here, relative to the Session's workspace root. */
export const NOTES_DIR = '.dsh/notes'

/** Deleted notes wait here, inside the directory they were deleted from. */
export const TRASH_DIR = '.trash'

/** Pictures are kept here, inside the shelf whose notes show them. */
export const IMAGES_DIR = '.assets'

/** Prefix of every route the pages call. */
export const API = '/agent-note/api'

/** Largest note, which is the largest text the editor opens and saves, in UTF-8 bytes. */
export { MAX_TEXT_BYTES as MAX_NOTE_BYTES } from '../packages/md-editor/src/shared.ts'

/** Largest picture a note takes, in bytes. */
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024

/** Picture formats by file extension: those that browsers show and agents can look at with dsh's `read_image`. */
export const IMAGE_TYPES: Partial<Record<string, string>> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
}

/** Shelf of the user's own notes. Every other shelf is the root of the workspace whose agents keep the notes. */
export const MINE = 'mine'

/** A note in a list. Its absolute path identifies it everywhere. */
export interface NoteRow {
  readonly path: string
  readonly shelf: string
  /** Folder below the user's library, `/`-separated; empty at its top and for agents' notes. */
  readonly folder: string
  readonly title: string
  readonly snippet: string
  /** Milliseconds since the epoch. */
  readonly updatedAt: number
  readonly pinned: boolean
  /** How many of its threads wait for the user: an agent has answered, or asks something. */
  readonly waiting?: number
  /** How many wait for an agent. */
  readonly unanswered?: number
  /** Set when agents have changed it, and the user has not said yet that they have seen that. */
  readonly changed?: true
  /** Set for a note in the trash. */
  readonly deletedAt?: number
}

export interface NoteList {
  /** Absolute path of the user's library; new notes are created below it. */
  readonly library: string
  /** The same as dsh has it, which may lead there through a link. */
  readonly libraryLink: string
  readonly folders: readonly string[]
  /** Workspaces whose agents keep notes. */
  readonly workspaces: readonly { readonly root: string; readonly title: string }[]
  readonly notes: readonly NoteRow[]
  /**
   * Notes and folders that were moved lately, whoever did that, and where each of them is by now. A page finds the note it
   * shows again by them. What is in a folder comes before the folder, as more is known of it, and where there is a note
   * now, none of them starts.
   */
  readonly moved: readonly Moved[]
}

/** Absolute paths of a note, or of a folder with all in it. */
export interface Moved {
  readonly from: string
  readonly to: string
}

/** Everything a page or an agent can do to notes besides editing their text. */
export type NoteChange =
  /** Agents' notes can be moved into the user's library, but nothing moves the other way. */
  | { readonly kind: 'move'; readonly path: string; readonly folder: string }
  | { readonly kind: 'pin'; readonly path: string; readonly pinned: boolean }
  | { readonly kind: 'trash'; readonly path: string }
  | { readonly kind: 'restore'; readonly path: string }
  /** Delete notes in the trash for good. */
  | { readonly kind: 'purge'; readonly paths: readonly string[] }
  | { readonly kind: 'createFolder'; readonly name: string }
  | { readonly kind: 'renameFolder'; readonly folder: string; readonly name: string }
  /** Move the folder's notes to the trash and remove it. */
  | { readonly kind: 'deleteFolder'; readonly folder: string }

/** What is kept beside a note, and is no part of its text. */
export interface Margin {
  readonly threads: readonly Thread[]
  /** The text without what agents changed since the user last said they had seen it. Not set when they changed nothing. */
  readonly before?: string
  /** The conversation that was about this note last. */
  readonly session?: string
  /** The answer it was made of. */
  readonly source?: { readonly session: string; readonly title: string }
}

/** A margin as the page gets it, with the version of the note it goes with. A note without a file has none. */
export interface MarginNow extends Margin {
  readonly version?: string
}

/** A comment on a note, and what was said about it since. */
export interface Thread {
  /** Short, as agents repeat it, and not used twice in a note. */
  readonly id: string
  /** Not set for a comment on the whole note. */
  readonly passage?: Anchor
  readonly messages: readonly Message[]
  readonly resolved?: boolean
  /**
   * The conversation it was sent to last, with its first messages. The rest are still to be sent.
   * `again`: nobody has answered what the user said last in them, and it is to be sent once more.
   */
  readonly sent?: { readonly session: string; readonly messages: number; readonly again?: boolean }
}

export interface Message {
  readonly by: 'user' | 'agent'
  /** Milliseconds since the epoch. */
  readonly at: number
  readonly text: string
  /** Of an agent: the conversation it answers from. */
  readonly session?: string
  /** Of an agent: it did what the comment asks, it did not and says why, or it needs the user to decide. */
  readonly outcome?: Outcome
  /** Answers to a question that the user can pick. */
  readonly options?: readonly string[]
}

export const OUTCOMES = ['changed', 'declined', 'question'] as const
export type Outcome = typeof OUTCOMES[number]

/** What is kept beside the result of a tool, for conversations to show. */
export interface OnRecord {
  /** How many notes a list has. */
  readonly total?: number
  readonly path?: string
  readonly title?: string
  /** What there is to see in the note since. */
  readonly did?: Deed
  /** The path it had before, as the agent gave it. */
  readonly from?: string
  /** In how many places a passage was replaced, or how many notes went to the trash with their folder. */
  readonly count?: number
}

/** `emptied`: a folder was deleted. Its name is the title then, and the path that of a note that was in it. */
export const DEEDS = ['wrote', 'rewrote', 'edited', 'asked', 'moved', 'trashed', 'restored', 'emptied', ...OUTCOMES] as const
export type Deed = typeof DEEDS[number]

/** What the user can do to the margin of a note. */
/** The last message of a thread that was sent. */
export interface SentUpTo {
  readonly id: string
  /** When the user wrote it. */
  readonly at: number
  /** Which one it was then. */
  readonly index: number
}

export type MarginChange =
  | { readonly kind: 'add'; readonly text: string; readonly passage?: Anchor }
  | { readonly kind: 'reply'; readonly id: string; readonly text: string }
  /** Say something else instead of a message that has not been sent. */
  | { readonly kind: 'edit'; readonly id: string; readonly text: string }
  | { readonly kind: 'resolve'; readonly id: string; readonly resolved: boolean }
  | { readonly kind: 'delete'; readonly id: string }
  /** A conversation has got these threads, up to these messages. */
  | { readonly kind: 'sent'; readonly session: string; readonly threads: readonly SentUpTo[] }
  /** What the user said last in these threads is to be sent once more, as nobody has answered it. */
  | { readonly kind: 'again'; readonly ids: readonly string[] }
  /** Where threads are, now that the text around them has changed. */
  | { readonly kind: 'place'; readonly passages: Readonly<Record<string, Anchor>> }
  /** The user has seen what agents changed, up to this version of the note. */
  | { readonly kind: 'accept'; readonly version: string }
  /** The conversation that is about the note now, or the answer it was made of. */
  | { readonly kind: 'link'; readonly session?: string; readonly source?: { readonly session: string; readonly title: string } }

/** Whether the user has said something in a thread that is still to be sent. */
export function isUnsent(thread: Thread): boolean {
  return thread.resolved !== true && thread.messages.slice(sentUpTo(thread)).some(({ by }) => by === 'user')
}

/** Whether a conversation has got the last message of a thread, though it may be sent once more. */
export function isGot({ messages, sent }: Thread): boolean {
  return messages.length <= (sent?.messages ?? 0)
}

/** How many messages of a thread come before what is to be sent. */
export function sentUpTo({ messages, sent }: Thread): number {
  return sent?.again === true ? messages.findLastIndex(({ by }) => by === 'agent') + 1 : sent?.messages ?? 0
}

/** Whether the user waits for an agent in a thread, which may not have got it yet. */
export function isUnanswered({ messages, resolved }: Thread): boolean {
  return resolved !== true && messages.at(-1)?.by === 'user'
}

/** Whether a conversation has got all the user said in a thread, and has not answered yet. */
export function isWithAgent(thread: Thread): boolean {
  return isUnanswered(thread) && !isUnsent(thread)
}

/** Whether it is the user's turn in a thread. */
export function isWaiting({ messages, resolved }: Thread): boolean {
  return resolved !== true && messages.at(-1)?.by === 'agent'
}

const NOTE_NAME = /^[\p{L}\p{N}][\p{L}\p{N}._-]{0,79}$/u
const FOLDER_NAME = /^[^./\\:\p{Cc}][^/\\:\p{Cc}]{0,79}$/u
const NOTE_PATH = /(?:^|\/)\.dsh\/notes\/([^/]+)\.md$/
const MARGIN_PATH = /(?:^|\/)\.dsh\/notes\/\.[^/]+\.md\.json$/
const TRASH_PATH = /(?:^|\/)\.dsh\/notes\/\.trash(?:\/|$)/
const IMAGE_ADDRESS = /^(?:\.{1,2}\/)*\.assets\/([^/]+)$/
const IMAGE_NAME = /^[^./\\:\p{Cc}][^/\\:\p{Cc}]*\.(?:png|jpe?g|gif|webp)$/iu

/** Whether a value names an agent's note: one path segment that cannot leave the notes directory. */
export function isNoteName(value: unknown): value is string {
  return typeof value === 'string' && NOTE_NAME.test(value)
}

/** Whether a value can name one folder of the user's library. */
export function isFolderName(value: unknown): value is string {
  return typeof value === 'string' && FOLDER_NAME.test(value) && value === value.trim()
}

/** Workspace-relative path of an agent's note. */
export function notePath(name: string): string {
  return `${NOTES_DIR}/${name}.md`
}

/** Name of the agent's note at a `/`-separated path, or undefined when the path is not one. */
export function noteNameOf(path: string): string | undefined {
  const name = NOTE_PATH.exec(path)?.[1]
  return isNoteName(name) ? name : undefined
}

/** Whether a `/`-separated path is the margin of a note in a workspace. */
export function isMarginPath(path: string): boolean {
  return MARGIN_PATH.test(path)
}

/** Whether a `/`-separated path leads into the trash of a workspace's notes. */
export function isTrashPath(path: string): boolean {
  return TRASH_PATH.test(path)
}

/**
 * File name of the shelf's picture an address in a note leads to, or undefined when it leads anywhere else.
 * How far up the address goes does not matter: a shelf has one directory for pictures.
 */
export function imageNameOf(address: string): string | undefined {
  const name = decoded(IMAGE_ADDRESS.exec(address)?.[1] ?? '')
  return IMAGE_NAME.test(name) ? name : undefined
}

/** A part of an address without its percent signs, or as it is when they are just that. */
export function decoded(written: string): string {
  try {
    return decodeURIComponent(written)
  } catch {
    return written
  }
}

/** How a note that is `depth` folders below its shelf writes the address of a picture. */
export function imageAddress(name: string, depth: number): string {
  // An agent may have named it with spaces or brackets, which would end the address in Markdown.
  const written = name.replace(/[^\p{L}\p{N}._~@+,=-]/gu, sign => encodeURIComponent(sign).replace(/^[!'()*]$/, bare => `%${bare.charCodeAt(0).toString(16)}`))
  return `${'../'.repeat(depth)}${IMAGES_DIR}/${written}`
}

/** Path of a new note of the user's. Its name only has to be free; people see its first line. */
export function newNotePath(library: string, folder: string, now: Date): string {
  const slash = library.includes('\\') ? '\\' : '/'
  const digits = (value: number, length = 2): string => String(value).padStart(length, '0')
  const date = `${now.getFullYear()}${digits(now.getMonth() + 1)}${digits(now.getDate())}`
  const time = `${digits(now.getHours())}${digits(now.getMinutes())}${digits(now.getSeconds())}${digits(now.getMilliseconds(), 3)}`
  return [library, ...folder === '' ? [] : folder.split('/'), `${date}-${time}.md`].join(slash)
}
