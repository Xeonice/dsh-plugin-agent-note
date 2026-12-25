/** What is beside the open note, as the Host last reported it. */
import type { MarginChange, MarginNow } from '../../both/contract.ts'
import type { NoteApi } from '../api.ts'
import { Store } from '../../../../md-comments/src/shared-with-plugins/client/store.ts'

/** The margin of one note; undefined until something is known of it. */
export class NoteMargin extends Store<MarginNow | undefined> {
  readonly #api: Pick<NoteApi, 'margin' | 'changeMargin'>
  readonly #path: string
  /** Goes up with every answer and every change under way. What was asked before that may be older. */
  #turn = 0

  /** @param known - what it was when the note was somewhere else. */
  constructor(api: Pick<NoteApi, 'margin' | 'changeMargin'>, path: string, known?: MarginNow) {
    super(known)
    this.#api = api
    this.#path = path
  }

  /** Read it again. A failure leaves what is there: the text of the note says what is wrong, and the next event asks again. */
  readonly refresh = async (): Promise<void> => {
    const turn = this.#turn += 1
    const margin = await this.#api.margin(this.#path).catch(() => undefined)
    if (margin !== undefined && this.#turn === turn) this.set(margin)
  }

  /** @returns the id of a comment that was added. */
  async change(change: MarginChange): Promise<string | undefined> {
    this.#turn += 1
    try {
      const { id, ...margin } = await this.#api.changeMargin(this.#path, change)
      this.#turn += 1
      this.set(margin)
      return id
    } catch (error: unknown) {
      void this.refresh()
      throw error
    }
  }
}
