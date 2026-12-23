/** Takes the composer's place while the agent waits: opens the note, saves pending edits, then answers. */
import { useEffect, useState } from 'react'
import { Button, IconCloseOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ComposerChainProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { PendingQuestion } from '@deepseek-ai/dsh-client-ui-user-questions/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { ConflictError, type OpenDocuments } from 'dsh-plugin-md-editor/client'
import { CONFIRM_LABEL, REVISE_LABEL, reviewedNote } from '../shared.ts'

export interface ReviewPanelInjected {
  documents: OpenDocuments
  openNote: (path: string) => void
  readonly hooks: {
    /** The Session whose right sidebar is on screen; opening a tab needs one. */
    readonly sidebarMounted: HostObservable<SessionId | undefined>
  }
}

type ReviewPanelProps = PropsRuntime<'conversation.composer'>
  & InjectFace<ReviewPanelInjected>
  & PropsLocale<'agentNote'>
  & { matched: PendingQuestion }

/** Reviews already opened once, so closing the tab is respected when the panel mounts again. */
const opened = new Set<string>()
/** What the user wrote but has not sent. dsh takes this panel down when another page or Session is shown. */
const drafts = new Map<string, string>()

/** Claim the composer only for a question this plugin's Host half asked. */
export function selectReview({ pendingInteraction }: ComposerChainProps): PendingQuestion | null {
  if (pendingInteraction?.kind !== 'question' || !('questions' in pendingInteraction)) return null
  const { questions } = pendingInteraction
  return questions.length === 1 && reviewedNote(questions[0]?.id ?? '') !== undefined ? pendingInteraction : null
}

export function ReviewPanel({ matched, documents, openNote, useSidebarMounted, t }: ReviewPanelProps) {
  const [feedback, setFeedback] = useState(() => drafts.get(matched.key) ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const mounted = useSidebarMounted(session => session === matched.sessionId)
  const item = matched.questions[0]
  const name = reviewedNote(item?.id ?? '') ?? ''
  const path = item?.detail ?? ''

  useEffect(() => {
    if (!mounted || opened.has(matched.key)) return
    opened.add(matched.key)
    openNote(path)
  }, [matched.key, mounted, openNote, path])

  const decide = async (label: string): Promise<void> => {
    setBusy(true)
    setError(undefined)
    try {
      // The agent reads the file as soon as it gets the answer, so the last keystrokes go first.
      await documents.flush(path)
    } catch (cause: unknown) {
      setBusy(false)
      setError(cause instanceof ConflictError
        ? t('review.conflict')
        : t('review.saveFailed', { error: cause instanceof Error ? cause.message : String(cause) }))
      openNote(path)
      return
    }
    try {
      const custom = feedback.trim()
      await matched.answer({ answers: [{ id: item?.id ?? '', selected: [label], ...custom === '' ? {} : { custom } }] })
      drafts.delete(matched.key)
    } catch (cause: unknown) {
      setBusy(false)
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  // This panel covers the composer and its stop button, so it needs its own way to take the turn back.
  const dismiss = async (): Promise<void> => {
    setBusy(true)
    setError(undefined)
    // Nothing is approved here, so text that cannot be saved does not hold the user back.
    await documents.flush(path).catch(() => {})
    try {
      await matched.dismiss()
      drafts.delete(matched.key)
    } catch (cause: unknown) {
      setBusy(false)
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  return (
    <div className="agent-note-review">
      <section aria-label={t('review.title')} aria-busy={busy}>
        <header>
          <span>{t('review.title')}</span>
          <button type="button" title={path} onClick={() => { openNote(path) }}>{t('review.open')}</button>
          <button type="button" aria-label={t('review.dismiss')} title={t('review.dismiss')} disabled={busy} onClick={() => { void dismiss() }}>
            <IconCloseOutlineRegular size={15} />
          </button>
        </header>
        <div className="agent-note-review-body">
          <h3>{name}</h3>
          <p>{item?.question}</p>
          <textarea
            rows={1}
            value={feedback}
            disabled={busy}
            aria-label={t('review.feedback')}
            placeholder={t('review.feedback')}
            onChange={(event) => {
              setFeedback(event.target.value)
              drafts.set(matched.key, event.target.value)
            }}
          />
          {error !== undefined && <p className="agent-note-error" role="alert">{error}</p>}
        </div>
        <footer>
          <Button variant="outline" disabled={busy} onClick={() => { void decide(REVISE_LABEL) }}>{t('review.revise')}</Button>
          <Button variant="primary" disabled={busy} onClick={() => { void decide(CONFIRM_LABEL) }}>{t('review.confirm')}</Button>
        </footer>
      </section>
    </div>
  )
}
