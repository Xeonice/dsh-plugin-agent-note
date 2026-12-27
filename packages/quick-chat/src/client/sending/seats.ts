/**
 * Whose text is in the message field of a conversation. dsh has one text for each conversation, whoever shows it: its own
 * page, or a box. A box puts what the user has begun there into it, and gives back what was in it when it goes.
 */
import type { DshInput } from './dsh-input.ts'
import type { Written } from '../../shared-with-plugins/client/written.ts'

type Field = Pick<DshInput, 'draft' | 'written' | 'put' | 'subscribe'>

interface Seat {
  readonly input: Field
  /** What was in the field before. */
  before: DshInput['draft']
  readonly onChange: (written: Written) => void
  stop: () => void
}

export class Seats {
  readonly #seats = new Map<string, Seat[]>()

  /**
   * Have the field for a box.
   * @param onChange - what the user has written in it by now.
   * @returns gives it back. It tells whether somebody else has the field then.
   */
  take(session: string, input: Field, written: Written, onChange: (written: Written) => void): () => boolean {
    const seats = this.#seats.get(session) ?? []
    this.#seats.set(session, seats)
    // Two boxes can be there for a moment while the user goes from one page to another.
    seats.at(-1)?.stop()
    const seat: Seat = { input, before: input.draft, onChange, stop: () => {} }
    seats.push(seat)
    input.put(written)
    this.#follow(seat)
    return () => {
      const at = seats.indexOf(seat)
      const isLast = at === seats.length - 1
      seats.splice(at, 1)
      if (isLast) {
        seat.stop()
        input.put(seat.before)
        const next = seats.at(-1)
        if (next !== undefined) this.#follow(next)
      } else {
        // The one that came after it gives back what this one has found.
        seats[at]!.before = seat.before
      }
      return seats.length > 0
    }
  }

  /** What was in the field before any box had it. Undefined while none has. */
  beforeIn(session: string): DshInput['draft'] | undefined { return this.#seats.get(session)?.[0]?.before }

  #follow(seat: Seat): void { seat.stop = seat.input.subscribe(() => { seat.onChange(seat.input.written) }) }
}
