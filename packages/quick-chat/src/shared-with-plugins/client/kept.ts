/** What the user has begun in the box and not sent, by the id of what it is about. The box is drawn and gone meanwhile, and a conversation comes and goes. */
import { BySubject } from './by-subject.ts'
import type { Picture } from '../../client/sending/conversations.ts'
import type { Parcel } from '../../client/sending/deliver.ts'

/** One for as long as the page is there. Whoever has it takes along what is in it when something goes elsewhere. */
export interface Kept {
  readonly typed: {
    get(id: string): string | undefined
    /** An empty text is none. */
    keep(id: string, text: string): void
    delete(id: string): boolean
  }
  readonly pictures: PictureStore
}

const NONE: readonly Picture[] = []

/** The pictures the user has added. */
export class PictureStore extends BySubject<readonly Picture[]> {
  override of(id: string): readonly Picture[] { return super.of(id) ?? NONE }

  add(id: string, pictures: readonly Picture[]): void { if (pictures.length > 0) this.put(id, [...this.of(id), ...pictures]) }

  /** Take out what the user does not want, or what a message had with it. What has been added since then goes with the next one. */
  takeOut(id: string, gone: readonly Pick<Picture, 'id'>[]): void {
    const left = this.of(id).filter(picture => !gone.some(one => one.id === picture.id))
    if (left.length < this.of(id).length) this.put(id, left.length === 0 ? undefined : left)
  }
}

/**
 * A message about something, with the pictures the user has added to it. What is kept of it goes once a conversation has it.
 * @param where - tells the id by now of what it is about.
 * @param onGot - what else changes then. The page draws all of that at once.
 */
export function withKept(parcel: Parcel, { typed, pictures }: Kept, where: () => string, onGot: (session: string) => void): Parcel {
  const added = pictures.of(where())
  return {
    ...parcel,
    pictures: [...parcel.pictures ?? [], ...added],
    onSent: async (session) => {
      typed.delete(where())
      pictures.takeOut(where(), added)
      onGot(session)
      await parcel.onSent?.(session)
    },
  }
}
