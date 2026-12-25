/** Below the comments on a note that is beside a conversation: sends those that no conversation has got there. */
import { useMemo, useSyncExternalStore, type ReactNode } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { reasonText } from 'dsh-plugin-md-editor/client'
import type { Translate } from '../locales.ts'
import { lastOf, outboundFor } from './message.ts'
import type { Sending } from '../open-note/NoteView.tsx'
import { isWithoutTools, type Talk, type Target } from './conversations.ts'
import { talkFailure } from './failure.ts'

const subscribeNothing = () => (): void => {}

export function SendBar({ talk, beside, path, title, threads, prepare, onSent, t }: Sending & {
  talk: Talk
  /** The conversation. Comments go nowhere else from there, unless its agent can do nothing with them. */
  beside: string
  t: Translate
}) {
  const state = useSyncExternalStore(talk.sends.subscribe, () => talk.sends.of(path))
  const sessions = useSyncExternalStore(talk.sessions.subscribe, talk.sessions.getSnapshot)
  const workspaces = useSyncExternalStore(talk.workspaces.subscribe, talk.workspaces.getSnapshot)
  const isSending = state?.isGoing === true
  // It may be one in which nothing was said yet.
  const choice = useMemo(() => talk.choiceOf(beside), [beside, sessions, talk])
  const standing = useSyncExternalStore(choice?.subscribe ?? subscribeNothing, () => choice?.getSnapshot().current)
  const isInVain = isWithoutTools(beside, sessions, standing)
  const send = async (target: Target): Promise<void> => {
    const note = talk.begin(path)
    if (note === undefined) return
    let failure: string | undefined
    try {
      try {
        await prepare()
      } catch (cause: unknown) {
        failure = t('send.unsaved', { error: reasonText(cause, t) })
        return
      }
      const sent = await talk.send(target, { ...outboundFor({ path: note.path, title, threads, text: '' }, t), name: 'session' in target ? title : t('send.name', { title: title === '' ? t('chat.untitled') : title }) })
      try {
        await onSent(sent, lastOf(threads), () => note.path)
      } finally {
        // What becomes of it is to be seen there, and not in the one on the left. The comments may not know that they are sent.
        if (sent !== beside) await talk.open(sent)
      }
    } catch (cause: unknown) {
      failure = talkFailure(cause, t)
    } finally {
      talk.finish(note, failure)
    }
  }
  const button = (variant: 'primary' | 'outline', label: ReactNode, target: Target): ReactNode => (
    <Button variant={variant} size="sm" disabled={isSending} onClick={() => { void send(target) }}>{label}</Button>
  )
  return (
    <footer className="md-comments-foot">
      {state?.isGoing === false && <p role="alert">{state.failure}</p>}
      {isInVain ? <p role="status">{t('send.noTools')}</p> : <span>{t('send.beside')}</span>}
      {isInVain && !isSending && button('outline', t('send.anyway'), { session: beside })}
      {isInVain && !isSending ? button('primary', t('send.toNew'), { workspace: workspaces.items.find(({ sessionIds }) => sessionIds.some(id => id === beside))?.workspaceId })
        : button('primary', isSending ? t('send.going') : t('send.go', { count: threads.length }), { session: beside })}
    </footer>
  )
}
