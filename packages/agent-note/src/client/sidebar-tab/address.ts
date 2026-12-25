/** Recognizes the file addresses this plugin edits. */
import { parseFileAddress } from '@deepseek-ai/dsh-util-workspace-path'
import { TRASH_DIR, noteNameOf, type NoteList } from '../../both/contract.ts'

export interface NoteAddress {
  readonly sessionId: string
  /** As the address has it: the note may be elsewhere by now, and the path of an agent's note may start at its workspace. */
  readonly path: string
  /** Of the file, without its ending. */
  readonly name: string
  /** Whether it is one of the user's own. */
  readonly isMine: boolean
}

/**
 * The Session and note a file address names, or undefined when it is not a note.
 * @param list - says where the user's library is, once that is known. Until then it is told by where dsh has the data of this plugin.
 */
export function parseNoteAddress(address: string, list: LibraryPlace | undefined): NoteAddress | undefined {
  const file = parseFileAddress(address)
  if (file?.scope !== 'session') return undefined
  const { sessionId, path } = file
  const name = noteNameOf(slashed(path).replace(IN_TRASH, ''))
  if (name !== undefined) return { sessionId, path, name, isMine: false }
  const mine = nameInLibrary(slashed(path), list)
  return mine === undefined ? undefined : { sessionId, path, name: mine, isMine: true }
}

export type LibraryPlace = Pick<NoteList, 'library' | 'libraryLink'>

const slashed = (path: string): string => path.replaceAll('\\', '/')

/** Agents' notes are in no folders, so what is left names the note as it was. */
const IN_TRASH = /(?<=(?:^|\/)\.dsh\/notes\/)\.trash\/(?=[^/]+$)/
const IN_LIBRARY = /\/data\/dsh-plugin-agent-note\/notes\/(.+)$/

function nameInLibrary(path: string, list: LibraryPlace | undefined): string | undefined {
  const root = list && [list.library, list.libraryLink].map(root => `${slashed(root)}/`).find(root => path.startsWith(root))
  const below = list === undefined ? IN_LIBRARY.exec(path)?.[1] : root && path.slice(root.length)
  const [first, ...rest] = below?.split('/') ?? []
  if (first === undefined) return undefined
  const parts = first === TRASH_DIR ? rest : [first, ...rest]
  // What is hidden is no note, and neither is what an address leads to by going up.
  return parts.some(part => part === '' || part.startsWith('.')) ? undefined : /^(.+)\.md$/.exec(parts.at(-1) ?? '')?.[1]
}
