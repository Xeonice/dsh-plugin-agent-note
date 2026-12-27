/** Rules both halves agree on: where notes live, what they may be called, and what crosses the API. */
import { OUTCOMES, type Thread, type ThreadChange } from '../../../md-comments/src/shared-with-plugins/both/threads.ts'

export {
  OUTCOMES, isGot, isUnanswered, isUnsent, isWaiting, isWithAgent, sentUpTo, type Message, type Outcome, type SentUpTo, type Thread, type ThreadChange,
} from '../../../md-comments/src/shared-with-plugins/both/threads.ts'

/** Agents keep their notes here, relative to the Session's workspace root. */
export const NOTES_DIR = '.dsh/notes'

/** Deleted notes wait here, inside the directory they were deleted from. */
export const TRASH_DIR = '.trash'

/** Pictures are kept here, inside the shelf whose notes show them. */
export const IMAGES_DIR = '.assets'

/** Prefix of every route the pages call. */
export const API = '/agent-note/api'

/** Largest note, which is the largest text the editor opens and saves, in UTF-8 bytes. */
export { MAX_TEXT_BYTES as MAX_NOTE_BYTES } from '../../../md-editor/src/shared-with-plugins/both/markdown-files.ts'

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
  /** Set when agents have changed it for a comment, and the user has not said yet that they have seen that. */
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
  /**
   * The text without what agents changed for comments since the user last said they had seen it. Not set when that is
   * nothing. What the user asks for in a conversation without a comment is not in it.
   */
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

/** What a page that shows the changes of agents says of them when it saves a note. Both are the text of the whole note. */
export interface SavedBeside {
  /** The `before` of the margin that it knows. By this the Host can tell that it is about the same changes. */
  readonly was: string
  /** What that is now, with all the user has done to the note since. */
  readonly before: string
}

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
export type MarginChange = ThreadChange
  /**
   * The user has seen what agents changed, up to this version of the note. `before`: they have seen only a part of it, and this
   * is what the note would say without the rest. `resolve`: the comment that part was for, which is closed with this.
   */
  | { readonly kind: 'accept'; readonly version: string; readonly resolve?: string; readonly before?: string }
  /** The conversation that is about the note now, or the answer it was made of. */
  | { readonly kind: 'link'; readonly session?: string; readonly source?: { readonly session: string; readonly title: string } }

const NOTE_NAME = /^[\p{L}\p{N}][\p{L}\p{N}._-]{0,79}$/u
const FOLDER_NAME = /^[^./\\:\p{Cc}][^/\\:\p{Cc}]{0,79}$/u
const NOTE_PATH = /(?:^|\/)\.dsh\/notes\/([^/]+)\.md$/
const MARGIN_PATH = /(?:^|\/)\.dsh\/notes\/\.[^/]+\.md\.(?:json|comments)$/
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
