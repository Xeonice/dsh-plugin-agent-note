/** Lists of notes as the page has them, for tests. */
import { MINE, type Moved, type NoteList, type NoteRow } from '../src/both/contract.ts'
import { movedTo } from '../src/client/begun.ts'
import type { PlaceOf } from '../../quick-chat/src/shared-with-plugins/client/by-subject.ts'

export const row = (path: string, title = ''): NoteRow => ({ path, shelf: MINE, folder: '', title, snippet: '', updatedAt: 0, pinned: false })
export const listOf = (library: string, moved: readonly Moved[], ...notes: NoteRow[]): NoteList => ({ library, libraryLink: library, folders: [], workspaces: [], notes, moved })
/** Where notes are after one move. */
export const going = (from: string, to: string): PlaceOf => path => movedTo(path, from, to)
