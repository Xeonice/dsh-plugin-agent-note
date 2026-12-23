/** One open note: its state on disk, the conflict it may be in, and the editor. Used by the page and the sidebar tab. */
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { NoteDocument, NoteDocuments } from './document.ts'
import { MarkdownEditor } from './editor/MarkdownEditor.tsx'
import type { NotePictures } from './editor/pictures.ts'
import type { Translate } from './locales.ts'

/** Hold a note open while a component shows it. */
export function useNoteDocument(documents: NoteDocuments, path: string | undefined): NoteDocument | undefined {
  const [open, setOpen] = useState<{ readonly path: string; readonly document: NoteDocument }>()
  useEffect(() => {
    if (path === undefined) return
    setOpen({ path, document: documents.retain(path) })
    return () => { documents.release(path) }
  }, [documents, path])
  return open?.path === path ? open?.document : undefined
}

export function NoteView({ document, pictures, autoFocus = false, onRestore, lead, actions, t }: {
  document: NoteDocument
  pictures: NotePictures
  autoFocus?: boolean
  /** Present for a deleted note, which is read-only until then. */
  onRestore?: (() => void) | undefined
  /** What the header starts and ends with. */
  lead?: ReactNode
  actions?: ReactNode
  t: Translate
}) {
  const state = useSyncExternalStore(document.subscribe, document.getSnapshot)
  const readOnly = onRestore !== undefined
  // The outcome of a save is in the state; there is nothing more to do about it here.
  const save = (): void => { document.flush().catch(() => {}) }
  return (
    <section className="agent-note">
      <header className="agent-note-head" data-window-drag>
        {lead}
        {state.phase === 'ready' && !readOnly && state.save !== 'conflict' && (
          <span className="agent-note-status" data-save={state.save} role="status">
            <span>{t(`save.${state.save}`, { error: state.error ?? '' })}</span>
            {state.save === 'failed' && <button type="button" onClick={save}>{t('save.retry')}</button>}
          </span>
        )}
        {actions}
      </header>
      {state.save === 'conflict' && (
        <div className="agent-note-conflict" role="alert">
          <span>{t('save.conflict')}</span>
          <Button variant="outline" size="sm" onClick={() => { document.keepMine().catch(() => {}) }}>{t('conflict.mine')}</Button>
          <Button variant="outline" size="sm" onClick={() => { document.takeTheirs() }}>{t('conflict.theirs')}</Button>
        </div>
      )}
      {readOnly && <p className="agent-note-hint">{t('note.readOnly')}<Button variant="outline" size="sm" onClick={onRestore}>{t('note.restore')}</Button></p>}
      {state.phase === 'loading' && <Message>{t('note.loading')}</Message>}
      {state.phase === 'missing' && <Message>{t('note.missing')}</Message>}
      {state.phase === 'failed' && (
        <Message>
          {t('note.failed', { error: state.error ?? '' })}
          <Button variant="outline" size="sm" onClick={() => { void document.load() }}>{t('save.retry')}</Button>
        </Message>
      )}
      {state.phase === 'ready' && (
        <MarkdownEditor
          text={state.text}
          readOnly={readOnly}
          autoFocus={autoFocus}
          pictures={pictures}
          onChange={text => { document.edit(text) }}
          onSave={save}
          t={t}
        />
      )}
    </section>
  )
}

export function Message({ children }: { children: ReactNode }) {
  return <div className="agent-note-message" role="status">{children}</div>
}
