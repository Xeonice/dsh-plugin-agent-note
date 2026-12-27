/** One open note under its header, with what is beside it. Used by the page and the sidebar tab. */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Button, IconQuoteOutlineRegular, IconSparkleRegular, IconWarningOutlineRegular, Toast } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { DocumentView, Remarks, SaveStatus, failureText, reasonText, type Anchor, type OpenDocument, type Pictures } from 'dsh-plugin-md-editor/client'
import type { BoxProps, Talk } from 'dsh-plugin-quick-chat/client'
import { COMMENT } from '../../../../md-comments/src/shared-with-plugins/client/icons.tsx'
import { useIgnored } from '../../../../md-comments/src/shared-with-plugins/client/ignored.ts'
import { isUnsent, isWaiting, type MarginChange, type MarginNow } from '../../both/contract.ts'
import { summaryOf } from '../../both/summary.ts'
import { DRAFT, begun, drafts, fieldOf, type Draft } from '../begun.ts'
import type { NoteApi } from '../api.ts'
import type { Translate } from '../locales.ts'
import { NewsBadge } from '../notes-page/ListPane.tsx'
import { enclosed, quoteOf } from '../note-to-agent/enclosed.ts'
import { putDown } from '../note-to-agent/put-down.ts'
import { subjectOf, type NoteToSend } from '../note-to-agent/subject.ts'
import { clearOf, type BoxField } from '../../../../quick-chat/src/shared-with-plugins/client/clear-of.ts'
import { WordedError } from '../../../../quick-chat/src/shared-with-plugins/client/outgoing.ts'
import { leftAfter } from './closing.ts'
import { NoteMargin } from './margin.ts'
import { Reverts } from './reverts.ts'
import { ChangesInView, saveReverts, shownChanges } from './shown-changes.ts'
import { SidePane, type Side } from './SidePane.tsx'
import { place } from './talking.tsx'
import { textUnder } from './text-under.ts'

/** How long the text has to rest before the comments are told where they are now. */
const SETTLE_MS = 800

const ICONS = { comments: COMMENT, quote: <IconQuoteOutlineRegular size={14} /> }

/** What the view does with conversations: over the note, or in the one the note is beside. */
export type Talking = {
  readonly sessions: Talk['sessions']
  readonly open: (session: string) => Promise<void>
  /** What the user is told when that fails. */
  readonly openFailure: (cause: unknown) => string
} & ({
  readonly box: (over: Pick<BoxProps, 'subject' | 'field' | 'onOpen'>) => ReactNode
} | {
  readonly sendBar: (note: NoteToSend) => ReactNode
  readonly ask: (about: { readonly path: string; readonly title: string; readonly passage: Anchor }) => void
})

export function NoteView({ path, document, pictures, margins, side, onSide: show, talking, autoFocus = false, onRestore, lead, actions, t }: {
  path: string
  document: OpenDocument
  pictures: Pictures
  margins: Pick<NoteApi, 'margin' | 'changeMargin' | 'follow'>
  /** What is shown beside the note, if anything. */
  side: Side | undefined
  onSide: (side: Side | undefined) => void
  talking: Talking
  autoFocus?: boolean
  /** Present for a deleted note, which is read-only until then. */
  onRestore?: (() => void) | undefined
  /** What the header starts and ends with. */
  lead?: ReactNode
  actions?: ReactNode
  t: Translate
}) {
  const readOnly = onRestore !== undefined
  const { phase, text, save } = useSyncExternalStore(document.subscribe, document.getSnapshot)
  // The note may go somewhere else while it is shown, and its margin goes with it.
  const known = useRef<MarginNow>(undefined)
  const store = useMemo(() => new NoteMargin(margins, path, known.current), [margins, path])
  const margin = useSyncExternalStore(store.subscribe, store.getSnapshot)
  known.current = margin
  useEffect(() => margins.follow(() => { void store.refresh() }), [margins, store])

  const [draft, setShownDraft] = useState(() => drafts.get(path))
  const setDraft = (draft: Draft | undefined): void => {
    if (draft === undefined) drafts.delete(path)
    else drafts.set(path, draft)
    setShownDraft(draft)
  }
  // One from before this view was there can have gone to the new path ahead of it. One that is begun in another view of the
  // same note meanwhile stays with that.
  const [earlier] = useState(() => [...drafts.values()])
  useEffect(() => { setShownDraft(shown => shown ?? earlier.find(draft => draft === drafts.get(path))) }, [earlier, path])
  const { quotes, without } = useSyncExternalStore(enclosed.subscribe, () => enclosed.of(path))
  /** Where the user writes to an agent. */
  const field = useRef<BoxField>(null)
  /** What the box can be moved about in. */
  const frame = useRef<HTMLDivElement>(null)
  const [failure, setFailure] = useState<{ readonly text: string; readonly id: number }>()
  const say = (text: string): void => { setFailure({ text, id: Date.now() }) }
  const fail = (cause: unknown): void => { say(failureText(cause, t)) }
  const title = useMemo(() => summaryOf(text).title, [text])

  /** The editor is made once, and what it offers does what the view would do now. */
  const now = useRef({ comment: (_passage: Anchor): void => {}, ask: (_passage: Anchor): void => {}, t })
  now.current = {
    comment: (passage) => {
      // What is written is about the other passage, and goes on being that.
      const isWriting = draft !== undefined && begun.has(fieldOf(path, DRAFT))
      setDraft(isWriting ? { ...draft } : { passage })
      if (isWriting) say(t('comment.unfinished'))
      show('comments')
    },
    ask: (passage) => {
      if ('ask' in talking) { talking.ask({ path, title, passage }); return }
      enclosed.change(path, { quotes: [...enclosed.of(path).quotes, quoteOf(passage)] })
      field.current?.focus()
    },
    t,
  }
  const [remarks] = useState(() => new Remarks([
    { id: 'comment', label: () => now.current.t('comment.add'), icon: COMMENT, shortcut: 'Mod-Alt-m', run: (passage) => { now.current.comment(passage) } },
    { id: 'ask', label: () => now.current.t('side.ask'), icon: <IconSparkleRegular size={16} />, shortcut: 'Mod-Alt-k', run: (passage) => { now.current.ask(passage) } },
  ]))
  const [inView] = useState(() => new ChangesInView(remarks))
  useEffect(() => {
    const hide = shownChanges.show(path, inView)
    return () => {
      // What is not saved yet goes while there is still somebody to say what it was written beside. The document tells what comes of it.
      document.flush().catch(() => {})
      hide()
    }
  }, [document, inView, path])
  useEffect(() => saveReverts(remarks, document), [document, remarks])
  const shown = useSyncExternalStore(remarks.subscribe, remarks.getSnapshot)
  const { active, pointed, changes, placed } = shown
  const onSide = (side: Side | undefined): void => {
    // Nothing is looked at any more, so that the next click on the same text shows it again.
    if (side === undefined) {
      remarks.activate(undefined)
      if (!begun.has(fieldOf(path, DRAFT))) setDraft(undefined)
    }
    show(side)
  }

  /** Bring something in the text into view. */
  const point = (id: string): void => { clearOf(field.current, frame.current === null ? undefined : textUnder(frame.current)?.scroller, remarks.elementOf(id), () => { remarks.activate(id, true) }) }

  const threads = margin?.threads
  const isBeside = side !== undefined
  useEffect(() => {
    remarks.comment([
      ...(readOnly ? [] : threads ?? []).flatMap(thread => thread.passage === undefined || thread.resolved === true ? [] : [{ id: thread.id, anchor: thread.passage, isDone: isWaiting(thread) && thread.messages.at(-1)!.outcome !== 'question' }]),
      ...draft?.passage === undefined || readOnly ? [] : [{ id: DRAFT, anchor: draft.passage }],
      ...readOnly ? [] : quotes.map(({ id, passage }) => ({ id, anchor: passage })),
    ])
    if (draft?.passage !== undefined && isBeside) remarks.activate(DRAFT)
  }, [draft, isBeside, quotes, readOnly, remarks, threads])

  // What the user has just typed is in the text, but not yet in what it is compared with.
  const isCurrent = phase === 'ready' && save === 'saved' && margin !== undefined && margin.version === document.version
  /** An agent has written it in another way, and nobody can see a difference. */
  const [isRewritten, setIsRewritten] = useState(false)
  useEffect(() => {
    if (!isCurrent) return
    const before = readOnly ? undefined : margin.before
    inView.compare(before, { text: document.getSnapshot().text, version: margin.version })
    setIsRewritten(before !== undefined && remarks.getSnapshot().changes.length === 0)
  }, [document, inView, isCurrent, margin, readOnly, remarks])
  /** Of what the user asks about, the text as it is now. */
  const renewQuotes = (): void => {
    const anchors = new Map(remarks.outdated().map(({ id, anchor }) => [id, anchor]))
    const { quotes } = enclosed.of(path)
    if (quotes.some(({ id }) => anchors.has(id))) enclosed.change(path, { quotes: quotes.map(quote => ({ ...quote, passage: anchors.get(quote.id) ?? quote.passage })) })
  }
  useEffect(() => {
    if (!isCurrent || readOnly) return
    const timer = setTimeout(() => {
      renewQuotes()
      const moved = remarks.outdated().filter(({ id }) => threads?.some(thread => thread.id === id))
      // The user does not wait for this, and the next change tries again.
      if (moved.length > 0) store.change({ kind: 'place', passages: Object.fromEntries(moved.map(({ id, anchor }) => [id, anchor])) }).catch(() => {})
    }, SETTLE_MS)
    return () => { clearTimeout(timer) }
  }, [isCurrent, placed, readOnly, remarks, store, threads])

  // A click on something in the text shows what there is to say about it.
  useEffect(() => {
    if (active === undefined || active === DRAFT && side !== undefined) return
    if (threads?.some(({ id }) => id === active) && placed.some(({ id }) => id === active)) onSide('comments')
    else if (side !== undefined && changes.some(({ id }) => id === active)) onSide('changes')
  }, [active, pointed])

  const [reverts] = useState(() => new Reverts())
  const change = async (change: MarginChange): Promise<boolean> => {
    try {
      // A comment needs a file to be beside, and one that says what it is on.
      if (change.kind === 'add') await document.flush()
      if (change.kind !== 'resolve' || !change.resolved || !await close(change.id)) await store.change(change)
      return true
    } catch (cause: unknown) {
      fail(cause)
      return false
    }
  }
  /** Close a comment, along with what agents have changed for it. @returns whether there was any of that. */
  const close = async (id: string): Promise<boolean> => {
    const leaves = (): readonly string[] | undefined => margin?.before === undefined ? undefined : leftAfter(id, margin.threads, remarks.getSnapshot())
    if (leaves() === undefined) return false
    await document.flush()
    const [seen, left] = [remarks.getSnapshot(), leaves()]
    if (left === undefined) return false
    const isAll = left.length === 0
    await store.change({
      kind: 'accept', version: document.version ?? '', resolve: id,
      ...isAll ? {} : { before: remarks.textWithout(left, document.getSnapshot().text) },
    })
    reverts.accept(margin!.threads, seen, isAll ? undefined : id)
    return true
  }
  const accept = async (): Promise<void> => {
    try {
      await document.flush()
      const seen = remarks.getSnapshot()
      await store.change({ kind: 'accept', version: document.version ?? '' })
      reverts.accept(store.getSnapshot()?.threads ?? [], seen)
      // Of what an agent says it has done nothing is left to do.
      for (const thread of store.getSnapshot()?.threads ?? []) {
        if (isWaiting(thread) && thread.messages.at(-1)!.outcome === 'changed') await store.change({ kind: 'resolve', id: thread.id, resolved: true })
      }
    } catch (cause: unknown) {
      fail(cause)
    }
  }
  const revert = (ids?: readonly string[]): void => {
    const was = remarks.getSnapshot()
    remarks.revert(ids)
    reverts.add(threads ?? [], was, remarks.getSnapshot())
  }
  // The text goes first, and with it whatever the user has to decide about that.
  useEffect(() => {
    if (!isCurrent || readOnly) return
    for (const due of reverts.due(margin.threads, remarks.getSnapshot())) void change({ kind: 'revert', ...due })
  }, [isCurrent, margin, readOnly, remarks, reverts, shown])

  const hasFile = margin?.version !== undefined
  const open = (session: string): void => { talking.open(session).catch((cause: unknown) => { say(talking.openFailure(cause)) }) }
  const unsent = threads?.filter(isUnsent) ?? []
  const ignored = useIgnored(threads, talking.sessions)
  const sendAgain = async (): Promise<void> => {
    if (!await change({ kind: 'again', ids: ignored })) return
    enclosed.change(path, { without: enclosed.of(path).without.filter(id => !ignored.includes(id)) })
    field.current?.focus()
  }
  const note: NoteToSend = {
    path, title, threads: unsent,
    prepare: async () => {
      try {
        renewQuotes()
        await document.flush()
      } catch (cause: unknown) {
        throw new WordedError(t('send.unsaved', { error: reasonText(cause, t) }))
      }
    },
    putDown: async (session, threads, where) => {
      const isLoss = threads.length > 0
      // There is no file yet to keep it beside, and nothing the agent would get twice.
      if (!isLoss && document.version === undefined) return
      const change: MarginChange = { kind: 'sent', session, threads }
      await putDown(at => at === path ? store.change(change) : margins.changeMargin(at, change), where, isLoss, t)
    },
  }
  const source = margin?.source
  const isOpen = side !== undefined && !readOnly && margin !== undefined
  const hasBox = !readOnly && 'box' in talking
  return (
    <div className="agent-note-view" data-side={isOpen ? side : undefined}>
      <div ref={frame} className="agent-note-text" data-under={hasBox && place.getSnapshot().y === 1 || undefined}>
        <DocumentView
          document={document}
          pictures={pictures}
          remarks={remarks}
          readOnly={readOnly}
          autoFocus={autoFocus}
          header={(
            <header className="agent-note-head" data-window-drag>
              {lead}
              {!readOnly && <SaveStatus document={document} t={t} />}
              {!readOnly && phase === 'ready' && (
                <button
                  type="button"
                  className="md-editor-icon agent-note-toggle"
                  title={t(isOpen ? 'side.close' : 'side.open')}
                  aria-label={t(isOpen ? 'side.close' : 'side.open')}
                  aria-expanded={isOpen}
                  onClick={() => { onSide(isOpen ? undefined : threads?.length === 0 && changes.length > 0 ? 'changes' : 'comments') }}
                >
                  {COMMENT}
                  {!isOpen && <NewsBadge waiting={threads?.filter(isWaiting).length} changed={margin?.before !== undefined} t={t} />}
                </button>
              )}
              {actions}
            </header>
          )}
          notice={readOnly ? phase === 'missing' ? undefined : <>{t('note.readOnly')}<Button variant="outline" size="sm" onClick={onRestore}>{t('note.restore')}</Button></>
            : source === undefined ? undefined
            : <span className="agent-note-source">{t('note.source')}<button type="button" onClick={() => { open(source.session) }}>{source.title}</button></span>}
          t={t}
        />
        {hasBox && phase === 'ready' && margin !== undefined && talking.box({
          subject: subjectOf({
            ...note, quotes, without,
            session: margin.session,
            all: margin.threads,
            // The user has not asked for this, and can do nothing about it.
            onSession: hasFile ? (session) => { store.change({ kind: 'link', session }).catch(() => {}) } : undefined,
            onComment: (id) => {
              onSide('comments')
              point(id)
            },
            onPoint: point,
            icons: ICONS,
          }, t),
          field,
          onOpen: open,
        })}
      </div>
      {isOpen && (
        <SidePane
          path={path}
          isEmpty={!hasFile && text === ''}
          isRewritten={isRewritten}
          side={side}
          onSide={onSide}
          margin={margin}
          remarks={shown}
          ignored={ignored}
          draft={draft}
          onDraft={setDraft}
          onChange={change}
          onPoint={point}
          onRevert={revert}
          onAccept={() => { void accept() }}
          foot={(
            <>
              {ignored.length > 0 && (
                <footer className="md-comments-foot">
                  <span>{t('send.ignored', { count: ignored.length })}</span>
                  <button type="button" className="md-comments-action" onClick={() => { void sendAgain() }}>{t('send.again')}</button>
                </footer>
              )}
              {unsent.length === 0 ? undefined
                : 'sendBar' in talking ? talking.sendBar(note)
                : unsent.some(({ id }) => without.includes(id)) && (
                  <footer className="md-comments-foot">
                    <span>{t('box.leftOut', { count: unsent.filter(({ id }) => without.includes(id)).length })}</span>
                    <button type="button" className="md-comments-action" onClick={() => { enclosed.change(path, { without: [] }) }}>{t('box.include')}</button>
                  </footer>
                )}
            </>
          )}
          t={t}
        />
      )}
      {failure !== undefined && (
        <Toast key={failure.id} text={failure.text} icon={<IconWarningOutlineRegular size={16} />} holdMs={6000} onDone={() => { setFailure(undefined) }} />
      )}
    </div>
  )
}
