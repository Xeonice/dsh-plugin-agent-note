/** What the user reads in the box, they need not read again on the page of the conversation. */
import type { Talk } from '../sending/conversations.ts'

/**
 * Tell dsh of all that is said in a conversation while the user has it in view, by the rules of dsh's own page: they have
 * read it once the window is in front of them, and what they mark as unread while they look at it stays that.
 * @returns what ends that.
 */
export function readAlong(talk: Pick<Talk, 'sessions' | 'unread' | 'read'>, session: string): () => void {
  const { sessions, unread } = talk
  if (unread === undefined) return () => {}
  const isUnread = (): boolean => unread.getSnapshot().get(session)?.completionUnread === true
  const isRunning = (): boolean => (sessions.getSnapshot().byId as Partial<Record<string, { readonly running: boolean }>>)[session]?.running === true
  /** There is an answer they have not read here. Without one, it was them who marked it. */
  let isNew = isUnread()
  const look = (): void => {
    if (isRunning()) isNew = true
    else if (isNew && isUnread() && document.visibilityState === 'visible' && document.hasFocus()) {
      isNew = false
      talk.read(session)
    }
  }
  const stops = [sessions.subscribe(look), unread.subscribe(look)]
  window.addEventListener('focus', look)
  document.addEventListener('visibilitychange', look)
  look()
  return () => {
    for (const stop of stops) stop()
    window.removeEventListener('focus', look)
    document.removeEventListener('visibilitychange', look)
  }
}
