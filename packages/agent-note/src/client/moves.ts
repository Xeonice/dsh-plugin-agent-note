/** Keeps what a page has of notes up with the notes themselves. Agents move them as well, and so do other pages. */
import { useEffect, useLayoutEffect, useRef } from 'react'
import type { OpenDocuments } from 'dsh-plugin-md-editor/client'
import type { NoteList } from '../both/contract.ts'
import { moveBegun, whereIn } from './begun.ts'
import type { NoteApi } from './api.ts'
import { isInTrash, type Library } from './library.ts'
import type { PlaceOf } from '../../../quick-chat/src/shared-with-plugins/client/by-subject.ts'
import type { Talk } from '../../../quick-chat/src/client/sending/conversations.ts'

export interface Kept {
  readonly documents: Pick<OpenDocuments, 'at' | 'move' | 'syncAll'>
  readonly library: Library
  readonly margins: Pick<NoteApi, 'follow'>
}

/** Take along what the user has begun in notes that are elsewhere now, and beside them. */
export function takeAlong(placeOf: PlaceOf, { documents, talk }: Pick<Kept, 'documents'> & { readonly talk: Pick<Talk, 'move'> | undefined }): void {
  // What is typed into a note that somebody else deletes is not for the trash. Until the user has decided about it, it
  // stays where it is, and so does all that is beside it.
  const staysAt = (path: string): boolean => isInTrash(placeOf(path)) && documents.at(path)?.dirty === true
  const go = (path: string): string => staysAt(path) ? path : placeOf(path)
  moveBegun(go)
  talk?.move(go)
  documents.move(path => isInTrash(path) || isInTrash(placeOf(path)) ? path : placeOf(path))
}

/**
 * Read the list and the open notes again whenever something has changed, and take along what the user has begun in notes
 * that are elsewhere now, and beside them.
 * @returns whether the list has been read since the page is there. Before that it may be one from when the user was here
 *   last, and where something was taken from by then, there may be another note now.
 */
export function useMoves(list: NoteList | undefined, talk: Talk | undefined, { documents, library, margins }: Kept): boolean {
  useEffect(() => margins.follow(() => {
    // The list says where files have gone, and those that are open are looked for there.
    void library.refresh().then(() => { documents.syncAll() })
  }), [documents, library, margins])

  const known = useRef(list)
  const isFresh = list !== known.current
  useLayoutEffect(() => {
    if (list !== undefined && isFresh) takeAlong(path => whereIn(list, path), { documents, talk })
  }, [list])
  return isFresh
}
