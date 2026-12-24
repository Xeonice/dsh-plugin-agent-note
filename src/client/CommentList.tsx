/** The comments on a note, each with what was said about it, and what the user can do next. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button, IconCheckOutlineRegular, IconEditOutlineRegular, IconTrashOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { Glyph, type Anchor, type RemarksState } from 'dsh-plugin-md-editor/client'
import { isGot, isUnsent, type MarginChange, type Message, type Thread } from '../shared.ts'
import { begun, fieldOf, keep, type Draft } from './begun.ts'
import type { Translate } from './locales.ts'
import { changesFor, listed, type Placed } from './margin.ts'

/** The id a passage has in the text while the user writes the comment on it. */
export const DRAFT = 'draft'

export const UNDO = <Glyph draw="M5.5 3 2.5 6l3 3M2.5 6H10a3.5 3.5 0 0 1 0 7H6" />

export function CommentList({ path, isEmpty, threads, remarks, ignored, draft, onDraft, onChange, onPoint, onRevert, t }: {
  path: string
  /** The note has no file, and gets none before it has text. */
  isEmpty: boolean
  threads: readonly Thread[]
  remarks: RemarksState
  /** Those that an agent has got and left without an answer. */
  ignored: readonly string[]
  draft: Draft | undefined
  onDraft: (draft: Draft | undefined) => void
  /** @returns whether it was done. */
  onChange: (change: MarginChange) => Promise<boolean>
  onPoint: (id: string) => void
  /** Take changes back that agents made in the text. */
  onRevert: (ids: readonly string[]) => void
  t: Translate
}) {
  const open = listed(threads, remarks.placed)
  const lost = open.findIndex(({ isLost }) => isLost)
  const resolved = threads.filter(thread => thread.resolved === true)
  const [showsResolved, setShowsResolved] = useState(false)
  const card = (placed: Placed): ReactNode => (
    <CommentCard
      key={placed.thread.id}
      path={path}
      placed={placed}
      active={remarks.active === placed.thread.id}
      changes={changesFor(placed, remarks).map(({ id }) => id)}
      isIgnored={ignored.includes(placed.thread.id)}
      onChange={onChange}
      onPoint={() => { onPoint(placed.thread.id) }}
      onRevert={onRevert}
      t={t}
    />
  )
  return (
    <div className="agent-note-cards">
      {draft !== undefined && (
        <article className="agent-note-card" data-active="">
          <Quote passage={draft.passage} t={t} />
          <Field
            name={fieldOf(path, DRAFT)}
            occasion={draft}
            placeholder={t('comment.placeholder')}
            answer={t('comment.add')}
            onDone={async (text) => {
              if (text !== undefined && !await onChange({ kind: 'add', text, ...draft.passage === undefined ? {} : { passage: draft.passage } })) return false
              onDraft(undefined)
              return true
            }}
            t={t}
          />
        </article>
      )}
      {open.length === 0 && draft === undefined && <p className="agent-note-empty">{t(isEmpty ? 'comment.noText' : 'comment.none')}</p>}
      {(lost === -1 ? open : open.slice(0, lost)).map(card)}
      {lost !== -1 && (
        <>
          <h3 className="agent-note-cards-title">{t('comment.lost')}</h3>
          {open.slice(lost).map(card)}
        </>
      )}
      {draft === undefined && !isEmpty && (
        <button type="button" className="agent-note-more" onClick={() => { onDraft({}) }}>{t('comment.whole')}</button>
      )}
      {resolved.length > 0 && (
        <button type="button" className="agent-note-more" aria-expanded={showsResolved} onClick={() => { setShowsResolved(!showsResolved) }}>
          {t(showsResolved ? 'comment.hideResolved' : 'comment.showResolved', { count: resolved.length })}
        </button>
      )}
      {showsResolved && resolved.map(thread => card({ thread, isLost: false }))}
    </div>
  )
}

function CommentCard({ path, placed: { thread }, active, changes, isIgnored, onChange, onPoint, onRevert, t }: {
  path: string
  placed: Placed
  active: boolean
  /** The changes in the text it is about. */
  changes: readonly string[]
  isIgnored: boolean
  onChange: (change: MarginChange) => Promise<boolean>
  onPoint: () => void
  onRevert: (ids: readonly string[]) => void
  t: Translate
}) {
  const { id, messages, resolved, passage } = thread
  const card = useRef<HTMLElement>(null)
  const [writing, setWriting] = useState(() => (['reply', 'edit'] as const).find(kind => begun.has(fieldOf(path, id, kind))))
  // It was clicked in the text.
  useEffect(() => { if (active) card.current?.scrollIntoView({ block: 'nearest' }) }, [active])
  const unsent = isUnsent(thread)
  /** No conversation has got the last word yet, so that it can still be another one. */
  const isNew = unsent && !isGot(thread)
  const last = messages.length - 1
  const { by, outcome } = messages[last]!
  const isOpen = resolved !== true
  /** An agent has dealt with it, and what the user may do about that is in one line with it. */
  const isAnswered = isOpen && by === 'agent' && outcome !== 'question'
  /** The question the last word is about: still open, or answered with something that has not been sent. */
  const asked = messages.findLastIndex(({ by }) => by === 'agent')
  const question = asked >= last - 1 && asked !== -1 && (asked === last || unsent) ? messages[asked] : undefined
  const say = async (text: string): Promise<void> => { await onChange({ kind: isNew && by === 'user' ? 'edit' : 'reply', id, text }) }
  const done = async (text: string | undefined): Promise<boolean> => {
    if (text !== undefined && !await onChange({ kind: writing === 'edit' ? 'edit' : 'reply', id, text })) return false
    setWriting(undefined)
    return true
  }
  const resolve = (resolved: boolean): void => { void onChange({ kind: 'resolve', id, resolved }) }
  const options = isOpen && writing === undefined && question?.options?.map(option => (
    <Button key={option} size="sm" variant="outline" aria-pressed={unsent && messages[last]!.text === option} onClick={(event) => { event.stopPropagation(); void say(option) }}>{option}</Button>
  ))
  return (
    <article ref={card} className="agent-note-card" data-active={active ? '' : undefined} data-resolved={resolved === true ? '' : undefined} onClick={onPoint}>
      <Quote passage={passage} t={t} />
      {messages.map((message, at) => {
        const isLast = at === last
        if (isLast && writing === 'edit') return <Field key={at} name={fieldOf(path, id, 'edit')} text={message.text} answer={t('comment.save')} onDone={done} t={t} />
        return (
          <div key={at} className="agent-note-said" data-by={message.by}>
            {message.by === 'agent' && (
              <header>
                <Outcome message={message} t={t} />
                {isLast && isAnswered && (
                  <span>
                    {writing === undefined && <Action label={t('comment.reply')} onClick={() => { setWriting('reply') }} />}
                    {outcome === 'changed' && changes.length > 0 && <Action icon={UNDO} label={t('change.revert')} onClick={() => { onRevert(changes) }} />}
                    <Action icon={<IconCheckOutlineRegular size={14} />} label={t('comment.resolve')} onClick={() => { resolve(true) }} />
                  </span>
                )}
              </header>
            )}
            <p>{message.text}</p>
          </div>
        )
      })}
      {options && by === 'user' && <div className="agent-note-options">{options}</div>}
      {writing === 'reply' && <Field name={fieldOf(path, id, 'reply')} placeholder={t('comment.replyPlaceholder')} answer={t('comment.reply')} onDone={done} t={t} />}
      {writing === undefined && !isAnswered && (
        <footer>
          {!isOpen ? <Action label={t('comment.reopen')} onClick={() => { resolve(false) }} />
            : by === 'agent' ? <>{options}<Action label={t('comment.replyMore')} onClick={() => { setWriting('reply') }} /></>
            : <small>{t(isNew ? 'comment.unsent' : unsent ? 'comment.again' : isIgnored ? 'comment.ignored' : 'comment.waiting')}</small>}
          <span>
            {isOpen && by === 'user' && (isNew
              ? <Action icon={<IconEditOutlineRegular size={14} />} title={t('comment.edit')} onClick={() => { setWriting('edit') }} />
              : <Action label={t('comment.replyMore')} onClick={() => { setWriting('reply') }} />)}
            {isOpen && !isNew && <Action icon={<IconCheckOutlineRegular size={14} />} title={t('comment.resolve')} onClick={() => { resolve(true) }} />}
            <Action icon={<IconTrashOutlineRegular size={14} />} title={t('comment.delete')} onClick={() => { void onChange({ kind: 'delete', id }) }} />
          </span>
        </footer>
      )}
    </article>
  )
}

function Quote({ passage, t }: { passage: Anchor | undefined; t: Translate }) {
  return passage === undefined ? <blockquote data-whole="">{t('comment.onWhole')}</blockquote> : <blockquote title={passage.exact}>{passage.original ?? passage.exact}</blockquote>
}

function Outcome({ message: { outcome }, t }: { message: Message; t: Translate }) {
  return outcome === undefined ? null : <b data-outcome={outcome}>{t(`outcome.${outcome}`)}</b>
}

/** A small button of a card; the card behind it does not hear the click. */
export function Action({ icon, label, title, onClick }: { icon?: ReactNode; label?: string; title?: string; onClick: () => void }) {
  return (
    <button type="button" className="agent-note-action" title={title} aria-label={title} onClick={(event) => { event.stopPropagation(); onClick() }}>
      {icon}
      {label}
    </button>
  )
}

/** Where the user writes a comment or an answer. What they have begun is still there when it comes back. */
function Field({ name, occasion, text = '', placeholder, answer, onDone, t }: {
  /** Tells it from all other fields. */
  name: string
  /** Another one each time the user asks for the field, which may be there already. */
  occasion?: object
  text?: string
  placeholder?: string
  /** What the button says that is done with it. */
  answer: string
  /** With what the user wrote, or without anything when they changed their mind. @returns whether that was done. */
  onDone: (text: string | undefined) => Promise<boolean>
  t: Translate
}) {
  const [value, setValue] = useState(begun.get(name) ?? text)
  const [busy, setBusy] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const element = field.current!
    element.focus()
    element.setSelectionRange(element.value.length, element.value.length)
  }, [occasion])
  // As high as its text.
  useEffect(() => {
    const element = field.current!
    element.style.height = '0'
    element.style.height = `${element.scrollHeight + 2}px`
  }, [value])
  const isEmpty = value.trim() === ''
  const finish = (text: string | undefined): void => {
    if (busy) return
    setBusy(true)
    void onDone(text).then((isDone) => { if (isDone) begun.delete(name) }).finally(() => { setBusy(false) })
  }
  return (
    <div className="agent-note-field" onClick={(event) => { event.stopPropagation() }}>
      <textarea
        ref={field}
        value={value}
        placeholder={placeholder}
        aria-label={placeholder ?? answer}
        rows={2}
        onChange={(event) => { setValue(event.target.value); keep(name, event.target.value, text) }}
        onKeyDown={(event) => {
          // Enter also ends a word that is being composed.
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Escape') { event.stopPropagation(); finish(undefined) }
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !isEmpty) { event.preventDefault(); finish(value) }
        }}
      />
      <div>
        <Button size="sm" variant="ghost" onClick={() => { finish(undefined) }}>{t('dialog.cancel')}</Button>
        <Button size="sm" variant="primary" disabled={isEmpty || busy} onClick={() => { finish(value) }}>{answer}</Button>
      </div>
    </div>
  )
}
