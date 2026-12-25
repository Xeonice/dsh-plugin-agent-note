/** Where the address of a note tab leads. That stays as it was opened, while the note goes elsewhere. */
import { Store } from '../../../../md-comments/src/shared-with-plugins/client/store.ts'
import { isInTrash } from '../library.ts'

/** What a tab was opened with. */
export interface Opened {
  readonly address: string
  /** Goes up each time the user opens the address again. */
  readonly revision: number
}

export class Lead extends Store<Opened & { readonly path: string } | undefined> {
  constructor() { super(undefined) }

  /** Path of the note that the tab shows; undefined until that is known. */
  pathOf(address: string): string | undefined {
    const now = this.getSnapshot()
    return now?.address === address ? now.path : undefined
  }

  /**
   * Where to look for the note. A tab stays with the one it shows, also when there is another one where that was. When
   * the user opens the address again, they want what is there now.
   * @param path - what the address says.
   */
  startOf({ address, revision }: Opened, path: string): string {
    return this.getSnapshot()?.revision === revision ? this.pathOf(address) ?? path : path
  }

  /**
   * Go where the note is.
   * @param from - where it was looked for, or has been so far.
   * @param isDirty - whether there is something typed at a path that is not saved. When somebody else deletes the note,
   *   that is not for the trash. It stays where it is, to be copied.
   */
  goOn({ address, revision }: Opened, from: string, to: string, isDirty: (path: string) => boolean): void {
    const at = this.pathOf(address) ?? from
    this.set({ address, revision, path: isInTrash(to) && !isInTrash(at) && isDirty(at) ? at : to })
  }
}

/** By the signal of the tab, which is its own for as long as it is open, also while another one is in front. */
const leads = new WeakMap<AbortSignal, Lead>()

export function leadOf(tab: AbortSignal): Lead {
  const lead = leads.get(tab) ?? new Lead()
  leads.set(tab, lead)
  return lead
}
