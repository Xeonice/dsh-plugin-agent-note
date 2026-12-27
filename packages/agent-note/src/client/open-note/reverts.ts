/** Answers of agents that say "changed" about something the user has taken back since, for as long as that stands. */
import type { RemarksState } from 'dsh-plugin-md-editor/client'
import type { AnswerIn } from '../../../../md-comments/src/shared-with-plugins/both/threads.ts'
import { changesFor, listed } from '../../../../md-comments/src/shared-with-plugins/client/placed.ts'
import { isWithAgent, type Message, type Thread } from '../../both/contract.ts'

type Shown = Pick<RemarksState, 'placed' | 'changes' | 'reverts'>

/** Why an answer is not true any more. */
interface Reason {
  readonly thread: string
  /** Which one of the answers in it. Agents change the text first and then say so, so it may still be to come. */
  readonly nth: number
  /** What the user did, as the editor calls it. */
  readonly revert: string
  /** Nothing in the note was left of what agents had changed, rather than nothing at the place of the comment. */
  readonly isOfAll: boolean
}

const keyOf = (thread: string, nth: number): string => `${thread} ${nth}`
const answersIn = (thread: Thread | undefined): readonly Message[] => thread?.messages.filter(({ by }) => by === 'agent') ?? []

/** Whether there is something again where nothing was left: of an agent that has gone on, or as the user has chosen its text over their own. */
function isBack({ thread, isOfAll }: Reason, threads: readonly Thread[], { placed, changes }: Shown): boolean {
  const place = listed(threads, placed).find(({ thread: { id } }) => id === thread)
  return (isOfAll ? changes : changesFor(place ?? {}, { changes })).length > 0
}

export class Reverts {
  /** Those that nobody can tell about before the note is saved and the answer is there. */
  #open: readonly Reason[] = []
  /** Those that hold until the user undoes what they did. */
  #holding: readonly Reason[] = []
  /** Answers about something the user has accepted. */
  readonly #accepted = new Set<string>()
  /** Answers that are marked beside the note since it was opened. */
  readonly #marked = new Set<string>()

  /**
   * The user has taken something back.
   * @param was - what there was to see in the note right before, and `now` right after.
   */
  add(threads: readonly Thread[], was: Shown, now: Shown): void {
    const revert = now.reverts.at(-1)
    if (revert === undefined || was.reverts.includes(revert)) return
    const left = new Set(now.changes.map(({ id }) => id))
    this.#open = [...this.#open, ...listed(threads, was.placed).flatMap((placed): Reason[] => {
      const { thread } = placed
      const own = changesFor(placed, was)
      // Nobody knows what an agent has changed for a comment on the whole note, or elsewhere in it. With nothing left it is gone as well.
      const isOfAll = own.length === 0
      if (isOfAll ? left.size > 0 : own.some(({ id }) => left.has(id))) return []
      const answers = answersIn(thread)
      const nth = answers.findLastIndex(({ outcome }) => outcome === 'changed')
      const answer = answers[nth]
      // One that the user has gone on from may be about something they had accepted before the note was opened.
      const isUntrue = answer !== undefined && answer.reverted !== true && !this.#accepted.has(keyOf(thread.id, nth)) && (!isOfAll || answer === thread.messages.at(-1))
      return [...isUntrue ? [nth] : [], ...isWithAgent(thread) ? [answers.length] : []].map(nth => ({ thread: thread.id, nth, revert, isOfAll }))
    })]
  }

  /**
   * The user has accepted what agents had changed.
   * @param was - what there was to see in the note before that.
   * @param only - the comment it was for, when that is not all of it.
   */
  accept(threads: readonly Thread[], was: Shown, only?: string): void {
    const isMeant = (id: string): boolean => only === undefined || id === only
    this.#open = this.#open.filter(reason => !isMeant(reason.thread) || !isBack(reason, threads, was))
    for (const thread of threads) if (isMeant(thread.id)) for (const nth of answersIn(thread).keys()) this.#accepted.add(keyOf(thread.id, nth))
  }

  /** Which answers are to be marked, or not to be any more, now that the note is saved. Each is told once. */
  due(threads: readonly Thread[], now: Shown): { readonly answers: readonly AnswerIn[]; readonly reverted: boolean }[] {
    const answerOf = ({ thread, nth }: Pick<Reason, 'thread' | 'nth'>): Message | undefined => answersIn(threads.find(({ id }) => id === thread))[nth]
    const stands = ({ revert }: Reason): boolean => now.reverts.includes(revert)
    const ready = this.#open.filter(reason => stands(reason) && answerOf(reason) !== undefined)
    this.#open = this.#open.filter(reason => !ready.includes(reason))
    this.#holding = [...this.#holding, ...ready.filter(reason => answerOf(reason)!.outcome === 'changed' && !isBack(reason, threads, now))]
    const untrue = new Set(this.#holding.filter(stands).map(({ thread, nth }) => keyOf(thread, nth)))
    const known = new Map(this.#holding.map(reason => [keyOf(reason.thread, reason.nth), reason]))
    return [true, false].flatMap((reverted) => {
      const answers = [...known].flatMap(([key, reason]) => {
        const answer = answerOf(reason)
        if (answer === undefined || untrue.has(key) !== reverted || this.#marked.has(key) === reverted) return []
        this.#marked[reverted ? 'add' : 'delete'](key)
        return [{ id: reason.thread, at: answer.at }]
      })
      return answers.length === 0 ? [] : [{ answers, reverted }]
    })
  }
}
