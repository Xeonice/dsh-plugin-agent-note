/** Comments that a conversation has got and left: it was stopped, has failed, or its model cannot use the tools for notes. */
import { useEffect, useState, useSyncExternalStore } from 'react'
import type { Thread } from '../shared.ts'
import { ignoredIn, type Talk } from './talk.ts'

/** A conversation is listed as running only a moment after it has got something. */
const START_MS = 2000

/** @returns ids of the threads that no agent is at work on any more. */
export function useIgnored(threads: readonly Thread[] | undefined, sessions: Talk['sessions'] | undefined): readonly string[] {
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

const subscribeNothing = (): (() => void) => () => {}
