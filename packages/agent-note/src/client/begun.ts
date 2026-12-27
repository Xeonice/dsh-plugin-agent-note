/** What the user has begun beside notes, by note. Pages come and go while it is not finished, and notes go elsewhere. */
import { DRAFT, Fields, draftFrom, fieldOf, takesKeyboard, type Draft } from '../../../md-comments/src/shared-with-plugins/client/fields.ts'
import { Lasting, isText, partsOf } from '../../../md-comments/src/shared-with-plugins/client/stored.ts'
import type { NoteList, NoteRow } from '../both/contract.ts'
import type { LibraryState } from './library.ts'
import { enclosed } from './note-to-agent/enclosed.ts'
import { FileStore, PictureStore } from '../../../quick-chat/src/shared-with-plugins/client/kept.ts'
import { BySubject, idIn, moveKeys, type PlaceOf } from '../../../quick-chat/src/shared-with-plugins/client/by-subject.ts'

export { DRAFT, fieldOf, type Draft } from '../../../md-comments/src/shared-with-plugins/client/fields.ts'

/** The comments the user is about to make, by note. What they have written there is in the fields. */
export const drafts = new Lasting<Draft>('agent-notes.drafts', draftFrom)

/** What is in the fields. Their names start with the path of the note, and that of the message box is the path itself. */
export const begun = new Fields('agent-notes.begun')

for (const [path, draft] of [...drafts]) {
  // With nothing written in it, it was only a click. The others are back without the user asking for them now.
  if (begun.has(fieldOf(path, DRAFT))) takesKeyboard(draft)
  else drafts.delete(path)
}

/** @param unchanged - what the field says when nobody has written in it. */
export const keep = (name: string, text: string, unchanged?: string): void => { begun.keep(name, text, unchanged) }

/** Pictures that go with the next message about a note. */
export const pictures = new PictureStore()
/** Other files from the user's computer that do. */
export const files = new FileStore()

class NewNotes extends BySubject<NoteRow> {
  override move(placeOf: PlaceOf): void {
    for (const row of [...this.getSnapshot().values()]) {
      const path = placeOf(row.path)
      if (path === row.path) continue
      this.put(row.path, undefined)
      this.put(path, { ...row, path, folder: folderAt(path, row) })
    }
  }
}

/** The folder of a new note that is at another path of the library now. */
function folderAt(path: string, { path: before, folder }: NoteRow): string {
  const [was, is] = [before, path].map(path => path.split(/[\\/]/))
  const depth = folder === '' ? 0 : folder.split('/').length
  return is!.slice(was!.length - 1 - depth, -1).join('/')
}

/** New notes without text. They have no file, so the Host does not list them. */
export const unwritten = new NewNotes({
  key: 'agent-notes.new',
  read(value) {
    const { path, shelf, folder, title, snippet, updatedAt, pinned } = partsOf(value)
    return isText(path) && isText(shelf) && isText(folder) && isText(title) && isText(snippet) && typeof updatedAt === 'number' && typeof pinned === 'boolean'
      ? { path, shelf, folder, title, snippet, updatedAt, pinned } : undefined
  },
})

/** The path of a note after the note, or a folder it was in, has gone from one place to another. */
export function movedTo(path: string, from: string, to: string): string {
  return path === from || path.startsWith(from) && /[/\\]/.test(path[from.length]!) ? to + path.slice(from.length) : path
}

/** Whether there is something beside a note that the user would miss. */
export function isBegun(path: string): boolean {
  return enclosed.of(path).quotes.length + pictures.of(path).length + files.of(path).length > 0 || [...begun.keys()].some(name => idIn(name) === path)
}

/** Take along all that is begun beside notes that are elsewhere now. */
export function moveBegun(placeOf: PlaceOf): void {
  for (const path of new Set([...begun.keys(), ...drafts.keys(), ...enclosed.getSnapshot().keys(), ...pictures.getSnapshot().keys(), ...files.getSnapshot().keys()].map(idIn))) {
    const to = placeOf(path)
    // What is begun there is not written over. This follows once the user is done with that.
    if (to === path || isBegun(to) || drafts.has(to)) continue
    const go = (other: string): string => other === path ? to : other
    moveKeys(begun, go)
    moveKeys(drafts, go)
    enclosed.move(go)
    pictures.move(go)
    files.move(go)
  }
  unwritten.move(placeOf)
}

/** Forget what is begun beside a note that is gone for good. */
export function dropBegun(path: string): void {
  for (const kept of [begun, drafts]) for (const name of [...kept.keys()]) if (idIn(name) === path) kept.delete(name)
  enclosed.put(path, undefined)
  pictures.put(path, undefined)
  files.put(path, undefined)
  unwritten.put(path, undefined)
}

/** Where a note is by now that was at this path. */
export const whereIn = ({ moved }: Pick<NoteList, 'moved'>, path: string): string => moved.reduce((path, { from, to }) => movedTo(path, from, to), path)

/**
 * Title of a note in what the page knows of the library. The path may be from before the note was moved, and the way an
 * address has it: with other slashes than the Host's, and by a link to the library.
 */
export const titleIn = (path: string | undefined) => ({ list }: Pick<LibraryState, 'list'>): string | undefined => {
  if (list === undefined || path === undefined) return undefined
  const own = list.library.includes('\\') ? path.replaceAll('/', '\\') : path
  const now = whereIn(list, movedTo(own, list.libraryLink, list.library))
  return list.notes.find(row => row.path === now)?.title
}
