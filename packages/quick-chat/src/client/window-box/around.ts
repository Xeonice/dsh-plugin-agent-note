/** What dsh shows around the box, by the parts of dsh that tell it. Any of them can be missing, and then nothing is known of that. */
import { Store } from '../../../../md-comments/src/shared-with-plugins/client/store.ts'

export interface Around {
  /** What is there in place of a conversation. Null when it is one, or a new one. */
  readonly panel: string | null
  /** The conversation on the page. */
  readonly session: string | undefined
}

export class AroundStore extends Store<Around> {
  constructor() { super({ panel: null, session: undefined }) }

  put(change: Partial<Around>): void { this.set({ ...this.getSnapshot(), ...change }) }
}
