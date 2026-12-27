/** What the user has begun in the box and not sent, by the id of what it is about. The box is drawn and gone meanwhile, and a conversation comes and goes. */
import { BySubject } from './by-subject.ts'
import type { AddedFile, Parcel, Picture } from './outgoing.ts'
import { forgetWritten } from './written.ts'

/** One for as long as the page is there. Whoever has it takes along what is in it when something goes elsewhere. */
export interface Kept {
  readonly typed: {
    get(id: string): string | undefined
    /** An empty text is none. */
    keep(id: string, text: string): void
    delete(id: string): boolean
  }
  readonly pictures: PictureStore
  readonly files: FileStore
}

const NONE: readonly never[] = []

/** What the user has added from their computer. */
class Added<T extends { readonly id: string }> extends BySubject<readonly T[]> {
  override of(id: string): readonly T[] { return super.of(id) ?? NONE }

  add(id: string, added: readonly T[]): void { if (added.length > 0) this.put(id, [...this.of(id), ...added]) }

  /** Take out what the user does not want, or what a message had with it. What has been added since then goes with the next one. */
  takeOut(id: string, gone: readonly Pick<T, 'id'>[]): void {
    const left = this.of(id).filter(added => !gone.some(one => one.id === added.id))
    if (left.length < this.of(id).length) this.put(id, left.length === 0 ? undefined : left)
  }
}

export class PictureStore extends Added<Picture> {}
/** Any other files. The browser has them as long as the page is there, and nothing to keep them in. */
export class FileStore extends Added<AddedFile> {}

/**
 * A message about something, with the pictures and files the user has added to it. What is kept of it goes once a conversation has it.
 * @param where - tells the id by now of what it is about.
 * @param onGot - what else changes then. The page draws all of that at once.
 */
export function withKept(parcel: Parcel, { typed, pictures, files }: Kept, where: () => string, onGot: (session: string) => void): Parcel {
  const [added, addedFiles] = [pictures.of(where()), files.of(where())]
  return {
    ...parcel,
    pictures: [...parcel.pictures ?? [], ...added],
    files: [...parcel.files ?? [], ...addedFiles],
    onSent: async (session) => {
      forgetWritten(typed, where())
      pictures.takeOut(where(), added)
      files.takeOut(where(), addedFiles)
      onGot(session)
      await parcel.onSent?.(session)
    },
  }
}
