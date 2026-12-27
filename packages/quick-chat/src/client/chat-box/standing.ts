/** How it goes on in the conversations about something while the box is not there, for whatever stands in for it. */
import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { stateOf, waitingIn, type Source, type Talk } from '../sending/conversations.ts'

/** What the user would open the box for: an agent waits for them, or is at work, or has said something they have not seen. */
export type Standing = 'asking' | 'running' | 'unseen'

/** What matters most comes first. */
const ORDER: readonly Standing[] = ['asking', 'running', 'unseen']

type Known = Pick<Talk, 'followed' | 'sends' | 'sessions' | 'workspaces' | 'pending'>

/** The conversations the user would open the box for, those that they have written to last at the end. The one on dsh's own page is there already. */
function callsOf({ followed, sessions, workspaces, pending }: Known, id: string, shownByDsh: string | undefined): ReadonlyMap<string, Standing> {
  const [now, places] = [sessions.getSnapshot(), workspaces.getSnapshot()]
  return new Map((followed.of(id) ?? []).filter(session => session !== shownByDsh && stateOf(session, now, places) === 'there').flatMap((session): [string, Standing][] =>
    waitingIn(pending.getSnapshot().get(session)) !== undefined ? [[session, 'asking']]
      : isRunning(now, session) ? [[session, 'running']]
      : [[session, 'unseen']]))
}

/** @param shownByDsh - the conversation the user sees elsewhere on the page. What goes on there is no news. */
export function standingOf(known: Known, id: string, shownByDsh: string | undefined): Standing | undefined {
  const [send, calls] = [known.sends.of(id), [...callsOf(known, id, shownByDsh).values()]]
  // What could not be sent is news as well.
  if (send !== undefined) calls.push(send.isGoing ? 'running' : 'unseen')
  return ORDER.find(standing => calls.includes(standing))
}

/**
 * The conversation to open the box with. The one the user has turned to last stays if there is something to come back to in
 * it, and no other one waits for them. A message that is on its way, or did not get there, is what they come back to as well.
 * @param chosen - where they have turned to last. Undefined for a new one.
 * @returns undefined when none of them has anything for the user.
 */
export function callerOf(known: Known, id: string, shownByDsh: string | undefined, chosen: string | undefined): string | undefined {
  if (known.sends.of(id) !== undefined) return undefined
  const calls = [...callsOf(known, id, shownByDsh)]
  const standing = ORDER.find(standing => calls.some(([, one]) => one === standing))
  const own = calls.find(([session]) => session === chosen)
  return (own !== undefined && (standing !== 'asking' || own[1] === 'asking') ? own : calls.findLast(([, one]) => one === standing))?.[0]
}

const isRunning = ({ byId }: ReturnType<Talk['sessions']['getSnapshot']>, session: string): boolean => (byId as Partial<Record<string, { readonly running: boolean }>>)[session]?.running === true

/** That an agent has gone on without an answer, only the question itself says. */
export function standingIn(known: Known, id: string, shownByDsh: string | undefined): Source<Standing | undefined> {
  const { followed, sends, sessions, workspaces, pending } = known
  return {
    getSnapshot: () => standingOf(known, id, shownByDsh),
    subscribe: (listener) => {
      const listen = (): (() => void)[] => [...pending.getSnapshot().values()].flatMap(question => question.subscribe?.(listener) ?? [])
      let questions = listen()
      const leave = (): void => { for (const stop of questions) stop() }
      const stops = [followed, sends, sessions, workspaces].map(source => source.subscribe(listener))
      stops.push(leave, pending.subscribe(() => {
        leave()
        questions = listen()
        listener()
      }))
      return () => { for (const stop of stops) stop() }
    },
  }
}

/** For what is there in place of the box, and only as long as it is: an answer the user has seen in dsh is not gone on with here. */
export function useStanding(talk: Talk, id: string, shownByDsh: string | undefined): Standing | undefined {
  const source = useMemo(() => standingIn(talk, id, shownByDsh), [talk, id, shownByDsh])
  const standing = useSyncExternalStore(source.subscribe, source.getSnapshot)
  useEffect(() => {
    if (standing === undefined && shownByDsh !== undefined && talk.followed.of(id)?.includes(shownByDsh) === true) talk.leave(id, shownByDsh)
  }, [talk, id, shownByDsh, standing])
  return standing
}
