/** Below the comments: sends those that no conversation has got to the one the file is open beside. */
import { useMemo, useSyncExternalStore } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { SendState } from '../beside-file/commented.ts'
import { isWithoutTool, type Conversations } from './conversation.ts'
import { sendFailure } from './failure.ts'
import type { Translate } from '../locales.ts'

const subscribeNothing = () => (): void => {}

export function SendBar({ count, sending, conversations, session, onSend, t }: {
  /** How many there are to send. */
  count: number
  sending: SendState | undefined
  conversations: Conversations
  session: string
  onSend: () => void
  t: Translate
}) {
  const sessions = useSyncExternalStore(conversations.sessions.subscribe, conversations.sessions.getSnapshot)
  // It may be one in which nothing was said yet.
  const choice = useMemo(() => conversations.choiceOf(session), [conversations, session, sessions])
  const standing = useSyncExternalStore(choice?.subscribe ?? subscribeNothing, () => choice?.getSnapshot().current)
  const isInVain = isWithoutTool(session, sessions, standing)
  const isGoing = sending?.isGoing === true
  return (
    <footer className="md-comments-foot">
      {sending?.isGoing === false && <p role="alert">{sendFailure(sending.cause, t)}</p>}
      {isInVain ? <p role="status">{t('send.noTool')}</p> : <span>{t('send.beside')}</span>}
      <Button variant={isInVain ? 'outline' : 'primary'} size="sm" disabled={isGoing} onClick={onSend}>
        {isGoing ? t('send.going') : isInVain ? t('send.anyway') : t('send.go', { count })}
      </Button>
    </footer>
  )
}
