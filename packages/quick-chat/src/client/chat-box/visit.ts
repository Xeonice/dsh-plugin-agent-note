/** What becomes of the box while it is on the page, step by step. Whoever comes back to the page finds it closed. */

export interface Visit {
  /** The user wants to see all of the conversation. It does not show before there is one. */
  readonly isWanted: boolean
  /** The user has closed it since they have pressed send. */
  readonly isClosed: boolean
  /** What was sent last, until the user has closed the box over it, or turned to another conversation. Another one each time. */
  readonly latest: { readonly to: string } | undefined
  /** The user wants to send something before they have answered the agent. */
  readonly isEarly: boolean
  /** What did not work out besides sending, in words. That goes on without it. */
  readonly problem: string | undefined
  /** What the user may not expect of the last try, which has worked. */
  readonly hint: string | undefined
}

/** One step from how it is by then, which is why the steps get it and nobody else has to know. */
export type Step = (visit: Visit) => Visit

export const ARRIVED: Visit = { isWanted: false, isClosed: false, latest: undefined, isEarly: false, problem: undefined, hint: undefined }

export const opened: Step = visit => ({ ...visit, isWanted: true })
export const closed: Step = visit => ({ ...visit, isWanted: false, isClosed: true, latest: undefined })
/** The user has something else to say than what the last try was about. */
export const calmed: Step = visit => visit.problem === undefined && visit.hint === undefined ? visit : { ...visit, problem: undefined, hint: undefined }
/** To another conversation, or a new one. */
export const turned: Step = visit => ({ ...visit, latest: undefined })
export const failed = (problem: string): Step => visit => ({ ...visit, problem })
export const hinted = (hint: string): Step => visit => ({ ...visit, hint })
/** @param shows - whether the question is to be seen only when it is open. */
export const early = (shows: boolean): Step => visit => ({ ...visit, isEarly: true, isWanted: visit.isWanted || shows })
/** The question is another one, or none. */
export const answered: Step = visit => visit.isEarly ? { ...visit, isEarly: false } : visit
/**
 * The user has pressed send.
 * @param hasSession - without one the box is not open, and does not open by itself as soon as there is one.
 */
export const pressed = (hasSession: boolean): Step => visit => ({ ...visit, isWanted: hasSession && visit.isWanted, isClosed: false, problem: undefined, hint: undefined })
/**
 * A conversation has it.
 * @param isAsking - whether it has a question by now. That can have a field, which would take the focus from what the user is writing.
 */
export const got = (to: string, isAsking: boolean): Step => {
  const latest = { to }
  return visit => ({ ...visit, latest, isWanted: visit.isWanted || !visit.isClosed && !isAsking })
}
