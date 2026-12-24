/** Below the comments on a note that is beside a conversation: sends those that no conversation has got there. */
import { useSyncExternalStore } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { reasonText } from 'dsh-plugin-md-editor/client'
import type { Translate } from './locales.ts'
import { lastOf, messageFor } from './message.ts'
import type { Sending } from './NoteView.tsx'
import type { Talk } from './talk.ts'
import { talkFailure } from './talk-failure.ts'

export function SendBar({ talk, beside, path, title, threads, prepare, onSent, t }: Sending & {
  talk: Talk
  /** The conversation. Comments go nowhere else from there. */
  beside: string
  t: Translate
}) {
  const state = useSyncExternalStore(talk.sends.subscribe, () => talk.sends.of(path))
  const isSending = state?.isGoing === true
  const send = async (): Promise<void> => {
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
      const sent = await talk.send({ session: beside }, { text: messageFor({ path: note.path, threads, text: '' }, t), name: title })
      await onSent(sent, lastOf(threads), () => note.path)
    } catch (cause: unknown) {
      failure = talkFailure(cause, t)
    } finally {
      talk.finish(note, failure)
    }
  }
  return (
    <footer className="agent-note-foot">
      {state?.isGoing === false && <p role="alert">{state.failure}</p>}
      <span>{t('send.beside')}</span>
      <Button variant="primary" size="sm" disabled={isSending} onClick={() => { void send() }}>
        {isSending ? t('send.going') : t('send.go', { count: threads.length })}
      </Button>
    </footer>
  )
}
