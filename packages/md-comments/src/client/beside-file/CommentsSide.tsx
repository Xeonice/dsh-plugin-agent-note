/** What there is to say about the text of a file: marks in it, the column beside it or below, and what else the user has to know. */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Button, IconCloseOutlineRegular, IconWarningOutlineRegular, Toast } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { reasonText, type Anchor } from 'dsh-plugin-md-editor/client'
import type { FileChange } from '../../both/contract.ts'
import { isWaiting } from '../../shared-with-plugins/both/threads.ts'
import { dropRestOfClicks } from './clicks.ts'
import { CommentList } from '../../shared-with-plugins/client/CommentList.tsx'
import { DRAFT } from '../../shared-with-plugins/client/fields.ts'
import { takesComments, unsentIn, type CommentedFiles } from './commented.ts'
import type { Conversations } from '../sending/conversation.ts'
import { sendFailure } from '../sending/failure.ts'
import type { Fields } from '../../shared-with-plugins/client/fields.ts'
import { leftIn, openIn } from './foot.ts'
import { COMMENT } from '../../shared-with-plugins/client/icons.tsx'
import { useIgnored } from '../../shared-with-plugins/client/ignored.ts'
import { isAsOnDisk, madeNow, placesNow } from './report-places.ts'
import { isWaitingQuestion } from '../../shared-with-plugins/client/placed.ts'
import { SendBar } from '../sending/SendBar.tsx'
import { StrayBar } from './StrayBar.tsx'

/** How long the text has to rest before the comments are told where they are now. */
const SETTLE_MS = 800

export interface SideInjected {
  files: CommentedFiles
  /** What the user has begun to write in the column. */
  begun: Fields
  conversations: Conversations
}

type SideProps = PropsRuntime<'md-editor.file.side'> & InjectFace<SideInjected> & PropsLocale<'mdComments'>

export function CommentsSide({ address, path = '', document, remarks, sessionId, files, begun, conversations, t }: SideProps) {
  const file = files.at(address)
  const state = useSyncExternalStore(file.subscribe, file.getSnapshot)
  const written = useSyncExternalStore(document.subscribe, document.getSnapshot)
  const { phase, text } = written
  const shown = useSyncExternalStore(remarks.subscribe, remarks.getSnapshot)
  const { now, failure, isOpen, draft, sending, isTaken, wanted } = state
  const threads = now?.threads
  const ignored = useIgnored(threads, conversations.sessions)
  const [toast, setToast] = useState<{ readonly text: string; readonly id: number }>()
  const say = (text: string): void => { setToast({ text, id: Date.now() }) }

  useEffect(() => file.follow(), [file])
  // A save gives the file another identity on the disk, and whoever has changed it may have put it there from elsewhere.
  const { version } = document
  useEffect(() => { file.look(version) }, [file, version])

  const isReadOnly = now?.isNewer === true
  /** What is offered in the text does what the view would do now. */
  const live = useRef({ begin: (_passage: Anchor): void => {}, leave: (): void => {}, t })
  live.current = {
    begin: (passage) => { if (!file.begin({ passage })) say(t('comment.unfinished')) },
    leave: () => {
      const moved = remarks.outdated()
      tellFile(() => moved)
    },
    t,
  }
  const canComment = now !== undefined && !isReadOnly
  useEffect(() => canComment ? remarks.offer({
    id: 'comment', label: () => live.current.t('comment.add'), icon: COMMENT, shortcut: 'Mod-Alt-m', run: (passage) => { live.current.begin(passage) },
  }) : undefined, [canComment, remarks])

  useEffect(() => {
    remarks.comment([
      ...(threads ?? []).flatMap(thread => thread.passage === undefined || thread.resolved === true ? [] : [{ id: thread.id, anchor: thread.passage, isDone: isWaiting(thread) && !isWaitingQuestion(thread) }]),
      ...draft?.passage === undefined ? [] : [{ id: DRAFT, anchor: draft.passage }],
    ])
  }, [draft, remarks, threads])
  // The text stays when this plugin is switched off.
  useEffect(() => () => { remarks.comment([]) }, [remarks])

  const { active, pointed, placed } = shown
  // A click on commented text shows what there is to say about it.
  useEffect(() => { if (active !== undefined && placed.some(({ id }) => id === active)) file.open() }, [active, pointed])
  /** Below the text, the column takes the place of what the user was looking at. */
  const keepInView = (): void => { remarks.elementOf(remarks.getSnapshot().active ?? '')?.scrollIntoView({ block: 'nearest' }) }
  const hasDraft = placed.some(({ id }) => id === DRAFT)
  useEffect(() => {
    if (!isOpen || !hasDraft) return
    remarks.activate(DRAFT)
    keepInView()
  }, [draft, hasDraft, remarks])
  useEffect(() => {
    // Without the column nothing is looked at any more, so that the next click on the same text shows it again.
    if (!isOpen) remarks.activate(undefined)
    else if (hasDraft && remarks.getSnapshot().active === undefined) remarks.activate(DRAFT)
    if (isOpen) keepInView()
  }, [isOpen, remarks])

  useEffect(() => {
    if (wanted === undefined || threads === undefined) return
    const isPlaced = placed.some(({ id }) => id === wanted)
    // The text is still to be drawn.
    if (!isPlaced && threads.some(({ id, passage }) => id === wanted && passage !== undefined)) return
    if (isPlaced) remarks.activate(wanted, true)
    file.want(undefined)
  }, [file, placed, remarks, threads, wanted])

  /** Tell the comments where they are, now that the text around them has changed. The user does not wait for this, and the next change tries again. */
  const settle = async (moved = remarks.outdated()): Promise<void> => {
    const places = placesNow(moved, threads ?? [])
    if (places !== undefined) await file.change(places).catch(() => {})
  }
  const tellFile = (moved = () => remarks.outdated()): void => {
    file.onPage = { path, prepare: async () => { await document.flush(); await settle(moved()) } }
  }
  useEffect(() => { tellFile() })
  // The comments can still be sent when the text is gone from the page, but this is the last look at where they are in it.
  useLayoutEffect(() => () => { live.current.leave() }, [])
  const isCurrent = isAsOnDisk(written) && canComment
  useEffect(() => {
    if (!isCurrent) return
    const timer = setTimeout(() => { void settle() }, SETTLE_MS)
    return () => { clearTimeout(timer) }
  }, [isCurrent, placed, threads])

  const change = async (change: FileChange): Promise<boolean> => {
    try {
      // A comment needs a file that says what it is on.
      if (change.kind === 'add') await document.flush()
      await file.change(change.kind === 'add' ? madeNow(change, remarks.outdated(), DRAFT) : change)
      return true
    } catch (cause: unknown) {
      say(sendFailure(cause, t))
      return false
    }
  }

  if (phase !== 'ready' || !takesComments(state)) return null
  const count = openIn(threads ?? [])
  const unsent = unsentIn(now).length
  const left = threads === undefined || isReadOnly ? undefined : leftIn(threads, ignored, t)
  return (
    <>
      {now?.stray !== undefined && !isReadOnly && <StrayBar key={now.stray.from} stray={now.stray} onChange={change} t={t} />}
      {isOpen && (
        <aside className="md-comments-side md-comments-beside" aria-label={t('side.label')} data-read-only={isReadOnly ? '' : undefined} onClickCapture={dropRestOfClicks}>
          <header>
            <div role="tablist">
              <button type="button" role="tab" aria-selected>
                {t('side.label')}
                {count > 0 && <b>{count}</b>}
              </button>
            </div>
            <button type="button" className="md-editor-icon" title={t('side.close')} aria-label={t('side.close')} onClick={() => { file.close() }}>
              <IconCloseOutlineRegular size={16} />
            </button>
          </header>
          {isReadOnly && <p className="md-comments-note">{t('side.newer')}</p>}
          {threads === undefined ? (
            <p className="md-comments-note" role="alert">
              {t('side.failed', { error: reasonText(failure, t) })}
              <Button variant="outline" size="sm" onClick={() => { void file.refresh() }}>{t('save.retry')}</Button>
            </p>
          ) : (
            <CommentList
              file={address}
              begun={begun}
              isEmpty={text === ''}
              threads={threads}
              remarks={shown}
              ignored={ignored}
              draft={draft}
              onDraft={(draft) => { file.draft(draft) }}
              onChange={change}
              onPoint={(id) => { remarks.activate(id, true) }}
              t={t}
            />
          )}
          {ignored.length > 0 && !isReadOnly && (
            <footer className="md-comments-foot">
              <span>{t('send.ignored', { count: ignored.length })}</span>
              <button type="button" className="md-comments-action" onClick={() => { void change({ kind: 'again', ids: ignored }) }}>{t('send.again')}</button>
            </footer>
          )}
          {unsent > 0 && !isTaken && <SendBar count={unsent} sending={sending} conversations={conversations} session={sessionId} onSend={() => { void file.send(conversations, sessionId, t) }} t={t} />}
          {left !== undefined && <footer className="md-comments-foot"><span>{left}</span></footer>}
        </aside>
      )}
      {toast !== undefined && <Toast key={toast.id} text={toast.text} icon={<IconWarningOutlineRegular size={16} />} holdMs={6000} onDone={() => { setToast(undefined) }} />}
    </>
  )
}
