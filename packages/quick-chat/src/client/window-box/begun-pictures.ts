/** The pictures the user has added in the box over the window. They are still there after a reload, but not after the user has quit dsh: there is no room for them where that would keep them. */
import { recall, remember } from '../../../../md-comments/src/shared-with-plugins/client/stored.ts'
import { PictureStore } from '../../shared-with-plugins/client/kept.ts'
import type { Picture } from '../../shared-with-plugins/client/outgoing.ts'
import { KEYS } from '../browser-keys.ts'
import { mediaTypeOf } from '../chat-box/picture.ts'
import { WINDOW } from './subject.ts'

/** Characters. A browser has about five million for all that a page keeps, and what the user has written is to have room too. */
const ROOM = 3_000_000

export class BegunPictures extends PictureStore {
  constructor() {
    super()
    this.add(WINDOW, picturesFrom(recall(KEYS.pictures, value => value)))
  }

  protected override set(value: ReadonlyMap<string, readonly Picture[]>): void {
    let room = ROOM
    const fitting = (value.get(WINDOW) ?? []).filter(({ data }) => {
      if (data.length > room) return false
      room -= data.length
      return true
    })
    remember(KEYS.pictures, new Map(fitting.map(picture => [picture.id, picture])))
    super.set(value)
  }
}

/** What the browser has kept can be from another version. */
function picturesFrom(kept: readonly (readonly [string, unknown])[]): readonly Picture[] {
  return kept.flatMap(([, value]) => {
    const { id, name, mediaType, data } = (typeof value === 'object' && value !== null ? value : {}) as Partial<Record<keyof Picture, unknown>>
    const type = mediaTypeOf(mediaType)
    return typeof id === 'string' && typeof name === 'string' && typeof data === 'string' && type !== undefined ? [{ id, name, mediaType: type, data }] : []
  })
}
