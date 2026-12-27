/** Below the comments on a note that is beside a conversation: sends those that no conversation has got there. */
import { useMemo, useSyncExternalStore, type ReactNode } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { isWithoutTools, type QuickChat } from 'dsh-plugin-quick-chat/client'
import type { Translate } from '../locales.ts'
import { packNote, type NoteToSend } from '../note-to-agent/subject.ts'
import type { Target } from '../../../../quick-chat/src/shared-with-plugins/client/outgoing.ts'

const subscribeNothing = () => (): void => {}

export function SendBar({ quickChat, beside, note, t }: {
  quickChat: QuickChat
  note: NoteToSend
  /** The conversation. Comments go nowhere else from there, unless its agent can do nothing with them. */
  beside: string
  t: Translate
}) {
  const { talk } = quickChat
  const { path, threads } = note
  const state = useSyncExternalStore(talk.sends.subscribe, () => talk.sends.of(path))
  const sessions = useSyncExternalStore(talk.sessions.subscribe, talk.sessions.getSnapshot)
  const workspaces = useSyncExternalStore(talk.workspaces.subscribe, talk.workspaces.getSnapshot)
  const isSending = state?.isGoing === true
  // It may be one in which nothing was said yet.
  const choice = useMemo(() => talk.choiceOf(beside), [beside, sessions, talk])
  const standing = useSyncExternalStore(choice?.subscribe ?? subscribeNothing, () => choice?.getSnapshot().current)
  const isInVain = isWithoutTools(beside, sessions, standing)
  const send = (target: Target): Promise<void> => quickChat.deliver(path, target, async (where) => {
    const parcel = await packNote(note, { threads, hasQuotes: false, text: '' }, where, t)
    return {
      ...parcel,
      onSent: async (session) => {
        try {
          await parcel.onSent?.(session)
        } finally {
          // What becomes of it is to be seen there, and not in the one on the left. The comments may not know that they are sent.
          if (session !== beside) await talk.open(session)
        }
      },
    }
  })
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
