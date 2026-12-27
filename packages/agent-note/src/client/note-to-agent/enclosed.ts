/** What of a note goes with the next message about it, besides what the user writes: passages they ask about, and its comments. */
import type { Anchor } from 'dsh-plugin-md-editor/client'
import { BySubject } from '../../../../quick-chat/src/shared-with-plugins/client/by-subject.ts'

/** A passage the user asks about. */
export interface Quote {
  readonly id: string
  readonly passage: Anchor
}

export interface Enclosed {
  readonly quotes: readonly Quote[]
  /** Comments the user does not want to go with it. Those that are made later do. */
  readonly without: readonly string[]
}

const NOTHING: Enclosed = { quotes: [], without: [] }

class Enclosures extends BySubject<Enclosed> {
  override of(path: string): Enclosed { return super.of(path) ?? NOTHING }

  change(path: string, change: Partial<Enclosed>): void { this.put(path, { ...this.of(path), ...change }) }

  /**
   * A conversation has got something about the note. Take out the passages that were in it. What has been added since goes
   * with the next message, and so do the comments that were left out of this one.
   */
  sent(path: string, sent: readonly Pick<Quote, 'id'>[]): void {
    const quotes = this.of(path).quotes.filter(({ id }) => !sent.some(one => one.id === id))
    this.put(path, quotes.length === 0 ? undefined : { quotes, without: [] })
  }
}

export const enclosed = new Enclosures()

let quotes = 0
/** A passage under a name that no comment has. */
export function quoteOf(passage: Anchor): Quote {
  quotes += 1
  return { id: `quote-${quotes}`, passage }
}
