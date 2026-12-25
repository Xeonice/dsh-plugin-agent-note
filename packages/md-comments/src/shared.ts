/** What both halves agree on: where the page asks for comments, and what crosses there. */
import type { Thread, ThreadChange } from './threads.ts'

/** Prefix of every route the page calls. Each takes the `session` and the `path` of a file, as a tab names it. */
export const API = '/md-comments/api'

/** What agents read and answer comments with. */
export const TOOL = 'md_comment'

/** The comments on a file, as `GET /comments` and `POST /comments` answer. */
export interface FileComments {
  readonly threads: readonly Thread[]
  /** Absolute path of the file they are kept in, whether it is there or not. The page hears through dsh when it changes. */
  readonly record: string
  /** Comments that may belong to this file, though they are kept beside another path. The user says whether they do. */
  readonly stray?: Stray
  /** A later version of this plugin has written them, and this one could lose what it does not know. They can only be looked at. */
  readonly isNewer?: boolean
}

export interface Stray {
  /** Absolute path of the file they were made on. */
  readonly from: string
  /** The same as the user knows it, from the root of the workspace. */
  readonly name: string
  /** How many would come along. */
  readonly count: number
  /** Whether nothing is at that path any more. Otherwise another file is there now. */
  readonly isGone: boolean
}

/** What the user can do with `POST /comments`. */
export type FileChange = ThreadChange
  /** The comments kept beside that path belong to this file. */
  | { readonly kind: 'attach'; readonly from: string }
  /** They do not, and the user is not asked about these two again. */
  | { readonly kind: 'refuse'; readonly from: string }

/** What is on record of a call of the tool, for conversations to show. */
export interface CallRecord {
  /** Absolute path of the file. */
  readonly path?: string
  /** How many comments still wait for an answer. */
  readonly left?: number
}
