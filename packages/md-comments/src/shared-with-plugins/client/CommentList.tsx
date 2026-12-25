/** The comments on a file, each with what was said about it, and what the user can do next. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button, IconCheckOutlineRegular, IconEditOutlineRegular, IconTrashOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { Anchor, RemarksState } from 'dsh-plugin-md-editor/client'
import { isGot, isUnsent, type Message, type Thread, type ThreadChange } from '../both/threads.ts'
import { fieldOf, takesKeyboard, type Draft, type Fields } from './fields.ts'
import { UNDO } from './icons.tsx'
import { changesFor, listed, type Placed } from './placed.ts'
import type { CommentTranslate } from './words.ts'

/** The id a passage has in the text while the user writes the comment on it. */
export const DRAFT = 'draft'

export function CommentList({ file, begun, isEmpty, threads, remarks, ignored, draft, onDraft, onChange, onPoint, onRevert, t }: {
  /** Tells the fields of this file from those of all others. */
  file: string
  /** What the user has begun to write in them. */
  begun: Fields
  /** There is nothing to comment on yet. */
  isEmpty: boolean
  threads: readonly Thread[]
  remarks: RemarksState
  /** Those that an agent has got and left without an answer. */
  ignored: readonly string[]
  draft: Draft | undefined
  onDraft: (draft: Draft | undefined) => void
  /** @returns whether it was done. */
  onChange: (change: ThreadChange) => Promise<boolean>
  onPoint: (id: string) => void
  /** Take changes back that agents made in the text, where these are kept track of. */
  onRevert?: ((ids: readonly string[]) => void) | undefined
  t: CommentTranslate
}) {
  const open = listed(threads, remarks.placed)
  const lost = open.findIndex(({ isLost }) => isLost)
  const resolved = threads.filter(thread => thread.resolved === true)
  const [showsResolved, setShowsResolved] = useState(false)
  const card = (placed: Placed): ReactNode => (
    <CommentCard
      key={placed.thread.id}
      file={file}
      begun={begun}
      placed={placed}
      active={remarks.active === placed.thread.id}
      pointed={remarks.pointed}
      changes={changesFor(placed, remarks).map(({ id }) => id)}
      isIgnored={ignored.includes(placed.thread.id)}
      onChange={onChange}
      onPoint={() => { onPoint(placed.thread.id) }}
      onRevert={onRevert}
      t={t}
    />
  )
  return (
    <div className="md-comments-cards">
      {draft !== undefined && (
        <article className="md-comments-card" data-active="">
          <Quote passage={draft.passage} t={t} />
          <Field
            begun={begun}
            name={fieldOf(file, DRAFT)}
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
      {open.length === 0 && draft === undefined && <p className="md-comments-empty">{t(isEmpty ? 'comment.noText' : 'comment.none')}</p>}
      {(lost === -1 ? open : open.slice(0, lost)).map(card)}
      {lost !== -1 && (
        <>
          <h3 className="md-comments-cards-title">{t('comment.lost')}</h3>
          {open.slice(lost).map(card)}
        </>
      )}
      {draft === undefined && !isEmpty && (
        <button type="button" className="md-comments-more" onClick={() => { onDraft({}) }}>{t('comment.whole')}</button>
      )}
      {resolved.length > 0 && (
        <button type="button" className="md-comments-more" aria-expanded={showsResolved} onClick={() => { setShowsResolved(!showsResolved) }}>
          {t(showsResolved ? 'comment.hideResolved' : 'comment.showResolved', { count: resolved.length })}
        </button>
      )}
      {showsResolved && resolved.map(thread => card({ thread, isLost: false }))}
    </div>
  )
}

function CommentCard({ file, begun, placed: { thread }, active, pointed, changes, isIgnored, onChange, onPoint, onRevert, t }: {
  file: string
  begun: Fields
  placed: Placed
  active: boolean
  /** Goes up with every click on commented text. */
  pointed: number
  /** The changes in the text it is about. */
  changes: readonly string[]
  isIgnored: boolean
  onChange: (change: ThreadChange) => Promise<boolean>
  onPoint: () => void
  onRevert: ((ids: readonly string[]) => void) | undefined
  t: CommentTranslate
}) {
  const { id, messages, resolved, passage } = thread
  const card = useRef<HTMLElement>(null)
  /** What the user is writing, and the object for the click that has asked for it. */
  const [{ writing, occasion }, setField] = useState<{ readonly writing?: 'reply' | 'edit'; readonly occasion?: object }>(() => {
    const writing = (['reply', 'edit'] as const).find(kind => begun.has(fieldOf(file, id, kind)))
    return writing === undefined ? {} : { writing }
  })
  const write = (writing: 'reply' | 'edit'): void => { setField({ writing, occasion: {} }) }
  // It was clicked in the text, maybe once more after the user has gone on to others.
  useEffect(() => { if (active) card.current?.scrollIntoView({ block: 'nearest' }) }, [active, pointed])
  const unsent = isUnsent(thread)
  /** No conversation has got the last word yet, so that it can still be another one. */
  const isNew = unsent && !isGot(thread)
  const last = messages.length - 1
  const { by, outcome, text: lastText } = messages[last]!
  const canEdit = isNew && by === 'user'
  // It was sent while the user was changing it. What they have written is for the next message then.
  useEffect(() => {
    if (writing === 'edit' && !canEdit) setField(begun.move(fieldOf(file, id, 'edit'), fieldOf(file, id, 'reply')) ? { writing: 'reply' } : {})
  }, [writing, canEdit])
  const isOpen = resolved !== true
  /** An agent has dealt with it, and what the user may do about that is in one line with it. */
  const isAnswered = isOpen && by === 'agent' && outcome !== 'question'
  /** The question the last word is about: still open, or answered with something that has not been sent. */
  const asked = messages.findLastIndex(({ by }) => by === 'agent')
  const question = asked >= last - 1 && asked !== -1 && (asked === last || unsent) ? messages[asked] : undefined
  const say = async (text: string): Promise<void> => { await onChange({ kind: canEdit ? 'edit' : 'reply', id, text }) }
  const done = async (text: string | undefined): Promise<boolean> => {
    if (text !== undefined && !await onChange({ kind: writing === 'edit' ? 'edit' : 'reply', id, text })) return false
    setField({})
    return true
  }
  const resolve = (resolved: boolean): void => { void onChange({ kind: 'resolve', id, resolved }) }
  /** An answer the user has written is not to be gone with a click on another one. */
  const canPick = isOpen && writing === undefined && (by === 'agent' || question?.options?.includes(lastText) === true)
  const options = canPick && question?.options?.map(option => (
    <Button key={option} size="sm" variant="outline" aria-pressed={unsent && lastText === option} onClick={(event) => { event.stopPropagation(); void say(option) }}>{option}</Button>
  ))
  return (
    <article ref={card} className="md-comments-card" data-active={active ? '' : undefined} data-resolved={resolved === true ? '' : undefined} onClick={onPoint}>
      <Quote passage={passage} t={t} />
      {messages.map((message, at) => {
        const isLast = at === last
        if (isLast && writing === 'edit' && canEdit) return <Field key={at} begun={begun} name={fieldOf(file, id, 'edit')} occasion={occasion} text={message.text} answer={t('comment.save')} onDone={done} t={t} />
        return (
          <div key={at} className="md-comments-said" data-by={message.by}>
            {message.by === 'agent' && (
              <header>
                <Outcome message={message} t={t} />
                {isLast && isAnswered && (
                  <span>
                    {writing === undefined && <Action label={t('comment.reply')} onClick={() => { write('reply') }} />}
                    {outcome === 'changed' && changes.length > 0 && onRevert !== undefined && <Action icon={UNDO} label={t('change.revert')} onClick={() => { onRevert(changes) }} />}
                    <Action icon={<IconCheckOutlineRegular size={14} />} label={t('comment.resolve')} onClick={() => { resolve(true) }} />
                  </span>
                )}
              </header>
            )}
            <p>{message.text}</p>
          </div>
        )
      })}
      {options && by === 'user' && <div className="md-comments-options">{options}</div>}
      {writing === 'reply' && <Field begun={begun} name={fieldOf(file, id, 'reply')} occasion={occasion} placeholder={t('comment.replyPlaceholder')} answer={t('comment.reply')} onDone={done} t={t} />}
      {writing === undefined && !isAnswered && (
        <footer>
          {!isOpen ? <Action label={t('comment.reopen')} onClick={() => { resolve(false) }} />
            : by === 'agent' ? <>{options}<Action label={t('comment.replyMore')} onClick={() => { write('reply') }} /></>
            : <small>{t(isNew ? 'comment.unsent' : unsent ? 'comment.again' : isIgnored ? 'comment.ignored' : 'comment.waiting')}</small>}
          <span>
            {isOpen && by === 'user' && (isNew
              ? <Action icon={<IconEditOutlineRegular size={14} />} title={t('comment.edit')} onClick={() => { write('edit') }} />
              : <Action label={t('comment.replyMore')} onClick={() => { write('reply') }} />)}
            {isOpen && !isNew && <Action icon={<IconCheckOutlineRegular size={14} />} title={t('comment.resolve')} onClick={() => { resolve(true) }} />}
            <Action icon={<IconTrashOutlineRegular size={14} />} title={t('comment.delete')} onClick={() => { void onChange({ kind: 'delete', id }) }} />
          </span>
        </footer>
      )}
    </article>
  )
}

function Quote({ passage, t }: { passage: Anchor | undefined; t: CommentTranslate }) {
  return passage === undefined ? <blockquote data-whole="">{t('comment.onWhole')}</blockquote> : <blockquote title={passage.exact}>{passage.original ?? passage.exact}</blockquote>
}

function Outcome({ message: { outcome }, t }: { message: Message; t: CommentTranslate }) {
  return outcome === undefined ? null : <b data-outcome={outcome}>{t(`outcome.${outcome}`)}</b>
}

/** A small button of a card; the card behind it does not hear the click. */
export function Action({ icon, label, title, onClick }: { icon?: ReactNode; label?: string; title?: string; onClick: () => void }) {
  return (
    <button type="button" className="md-comments-action" title={title} aria-label={title} onClick={(event) => { event.stopPropagation(); onClick() }}>
      {icon}
      {label}
    </button>
  )
}

/** Where the user writes a comment or an answer. What they have begun is still there when it comes back. */
function Field({ begun, name, occasion, text = '', placeholder, answer, onDone, t }: {
  begun: Fields
  /** Tells it from all other fields. */
  name: string
  /** Another one each time the user asks for the field, which may be there already. None when it is only back. */
  occasion?: object | undefined
  text?: string
  placeholder?: string
  /** What the button says that is done with it. */
  answer: string
  /** With what the user wrote, or without anything when they changed their mind. @returns whether that was done. */
  onDone: (text: string | undefined) => Promise<boolean>
  t: CommentTranslate
}) {
  const [value, setValue] = useState(begun.get(name) ?? text)
  const [busy, setBusy] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (!takesKeyboard(occasion)) return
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
    <div className="md-comments-field" onClick={(event) => { event.stopPropagation() }}>
      <textarea
        ref={field}
        value={value}
        placeholder={placeholder}
        aria-label={placeholder ?? answer}
        rows={2}
        // What is written while it is being sent would be in neither.
        readOnly={busy}
        onChange={(event) => { setValue(event.target.value); begun.keep(name, event.target.value, text) }}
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
