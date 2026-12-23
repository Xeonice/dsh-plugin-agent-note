/** Rules both halves agree on: where notes live, what they may be called, and what crosses the API. */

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

/** Answer values of a review; the panel shows localized copy for them. */
export const CONFIRM_LABEL = 'Confirm'
export const REVISE_LABEL = 'Request changes'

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
  /** Set for a note in the trash. */
  readonly deletedAt?: number
}

export interface NoteList {
  /** Absolute path of the user's library; new notes are created below it. */
  readonly library: string
  readonly folders: readonly string[]
  /** Workspaces whose agents keep notes. */
  readonly workspaces: readonly { readonly root: string; readonly title: string }[]
  readonly notes: readonly NoteRow[]
}

/** Everything a page can do to notes besides editing their text. */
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

const NOTE_NAME = /^[\p{L}\p{N}][\p{L}\p{N}._-]{0,79}$/u
const FOLDER_NAME = /^[^./\\:\p{Cc}][^/\\:\p{Cc}]{0,79}$/u
const NOTE_PATH = /(?:^|\/)\.dsh\/notes\/([^/]+)\.md$/
const IMAGE_ADDRESS = /^(?:\.{1,2}\/)*\.assets\/([^/]+)$/
const IMAGE_NAME = /^[^./\\:\p{Cc}][^/\\:\p{Cc}]*\.(?:png|jpe?g|gif|webp)$/iu
const REVIEW_ID_PREFIX = 'agent-note-review:'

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

/** Question id that marks a user question as the review of one note. */
export function reviewId(name: string): string {
  return `${REVIEW_ID_PREFIX}${name}`
}

/** Note named by a question id, or undefined when the question is not a note review. */
export function reviewedNote(questionId: string): string | undefined {
  if (!questionId.startsWith(REVIEW_ID_PREFIX)) return undefined
  const name = questionId.slice(REVIEW_ID_PREFIX.length)
  return isNoteName(name) ? name : undefined
}
