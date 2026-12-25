/** Comments that a conversation has got and left: it was stopped, has failed, or its model cannot use the tool for comments. */
import { useEffect, useState, useSyncExternalStore } from 'react'
import type { SessionListState, SessionReference } from '@deepseek-ai/dsh-api-session-controller/client'
import { isWithAgent, type Thread } from '../both/threads.ts'
import type { Store } from './store.ts'

type SessionId = SessionReference['sessionId']
/** The list of conversations, as dsh has it for the page. */
export type SessionList = Pick<Store<SessionListState>, 'getSnapshot' | 'subscribe'>

/** A conversation is listed as running only a moment after it has got something. */
const START_MS = 2000

/** @returns ids of the threads that no agent is at work on any more. */
export function useIgnored(threads: readonly Thread[] | undefined, sessions: SessionList | undefined): readonly string[] {
  const list = useSyncExternalStore(sessions?.subscribe ?? subscribeNothing, () => sessions?.getSnapshot())
  const isKnown = threads !== undefined && list?.phase === 'ready'
  const now = isKnown ? ignoredIn(threads, list) : []
  const key = now.join(' ')
  /** Those that have been so for long enough, and all that were so to begin with. */
  const [settled, setSettled] = useState<string>()
  const before = settled?.split(' ') ?? now
  const isNew = now.some(id => !before.includes(id))
  useEffect(() => {
    if (!isKnown) return
    if (!isNew) { setSettled(key); return }
    const timer = setTimeout(() => { setSettled(key) }, START_MS)
    return () => { clearTimeout(timer) }
  }, [isKnown, isNew, key])
  return now.filter(id => before.includes(id))
}

/** The threads whose conversation has got what the user said, and has come to rest without an answer to it. */
export function ignoredIn(threads: readonly Thread[], sessions: SessionListState): string[] {
  return threads.filter(thread => isWithAgent(thread) && !isStillOn(thread.sent?.session as SessionId, sessions)).map(({ id }) => id)
}

/** Whether something may still come of what a conversation was sent. */
function isStillOn(session: SessionId, { byId, projectionsBySession }: SessionListState): boolean {
  const { subagentCatalog, inbox } = projectionsBySession[session]?.values ?? {}
  return byId[session]?.running === true
    // It goes on once those are done that it has given the work to.
    || subagentCatalog?.some(({ id }) => byId[id]?.running === true) === true
    || inbox?.['next-step'].some(isFromUser) === true
}

/** Of what waits in a conversation: the user has added it while the agent was at work. It goes along with their next message. */
export const isFromUser = (message: unknown): boolean => (message as { readonly source?: { readonly kind?: unknown } } | null)?.source?.kind === 'user'

const subscribeNothing = (): (() => void) => () => {}
