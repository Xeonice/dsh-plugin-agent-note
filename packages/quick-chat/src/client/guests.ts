/** What other plugins tell the box about what is theirs. For all else, it goes by what it knows itself. */
import { linesOf } from '../../../md-comments/src/shared-with-plugins/both/lines.ts'
import { Store } from '../../../md-comments/src/shared-with-plugins/client/store.ts'
import type { Reading } from './chat-box/last-words.ts'
import type { Source } from './sending/conversations.ts'

export interface Guest {
  /** A page of its own, by the name dsh has for it, that has such a box already. The one over the window stays away from there. */
  readonly page?: string
  /** Puts into words what agents say and do. Of several, the first one does. */
  readonly reading?: Source<Reading>
  /**
   * Whether a message that names this file says of what is quoted from it which heading that is under. A heading can read just
   * like a place in a file, and is not to be taken for one.
   */
  readonly saysHeadings?: (path: string) => boolean
  /** Whether what shows this file has a way of its own to write to an agent. The box does not come up by itself beside it. */
  readonly writesItself?: (path: string) => boolean
}

/** As it is written, and without a word about what an agent does. */
const PLAIN: Reading = { plain: markdown => linesOf(markdown).join(' '), doing: () => undefined }

export class Guests extends Store<readonly Guest[]> {
  constructor() { super([]) }

  /** @returns what takes it back. */
  join(guest: Guest): () => void {
    this.set([...this.getSnapshot(), guest])
    return () => { this.set(this.getSnapshot().filter(one => one !== guest)) }
  }

  readonly saysHeadings = (path: string): boolean => this.getSnapshot().some(guest => guest.saysHeadings?.(path) === true)

  readonly writesItself = (path: string): boolean => this.getSnapshot().some(guest => guest.writesItself?.(path) === true)

  readonly reading: Source<Reading> = {
    getSnapshot: () => this.#reader()?.getSnapshot() ?? PLAIN,
    subscribe: (listener) => {
      let stop = this.#reader()?.subscribe(listener)
      const stopGuests = this.subscribe(() => {
        stop?.()
        stop = this.#reader()?.subscribe(listener)
        listener()
      })
      return () => {
        stopGuests()
        stop?.()
      }
    },
  }

  #reader(): Source<Reading> | undefined { return this.getSnapshot().find(({ reading }) => reading !== undefined)?.reading }
}
