/** One open document: whether it is saved, the conflict it may be in, and the editor. */
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { OpenDocument, OpenDocuments } from './document.ts'
import { MarkdownEditor } from './editor/MarkdownEditor.tsx'
import type { Pictures } from './editor/pictures.ts'
import { reasonText } from './failure.ts'
import type { Translate } from './locales.ts'

/** Hold a document open while a component shows it. */
export function useDocument(documents: OpenDocuments, path: string | undefined): OpenDocument | undefined {
  const [open, setOpen] = useState<{ readonly path: string; readonly document: OpenDocument }>()
  useEffect(() => {
    if (path === undefined) return
    setOpen({ path, document: documents.retain(path) })
    return () => { documents.release(path) }
  }, [documents, path])
  return open?.path === path ? open?.document : undefined
}

export function DocumentView({ document, pictures, readOnly = document.readOnly, autoFocus = false, header, notice, scrollRef, t }: {
  document: OpenDocument
  pictures: Pictures
  readOnly?: boolean
  autoFocus?: boolean
  header?: ReactNode
  /** What the user should know before reading. */
  notice?: ReactNode
  /** Takes the element that scrolls. */
  scrollRef?: ((element: HTMLDivElement | null) => void) | undefined
  t: Translate
}) {
  const { phase, text, save, cause, stale } = useSyncExternalStore(document.subscribe, document.getSnapshot)
  return (
    <section className="md-editor">
      {header}
      {save === 'conflict' && (
        <div className="md-editor-conflict" role="alert">
          <span>{t('save.conflict')}</span>
          <Button variant="outline" size="sm" onClick={() => { document.keepMine().catch(() => {}) }}>{t('conflict.mine')}</Button>
          <Button variant="outline" size="sm" onClick={() => { document.takeTheirs() }}>{t('conflict.theirs')}</Button>
        </div>
      )}
      {stale !== undefined && save !== 'conflict' && (
        <div className="md-editor-conflict" role="alert">
          <span>{t('file.stale', { error: reasonText(stale, t) })}</span>
          <Button variant="outline" size="sm" onClick={() => { void document.sync() }}>{t('save.retry')}</Button>
        </div>
      )}
      {notice !== undefined && <p className="md-editor-notice">{notice}</p>}
      {phase === 'loading' && <Message>{t('file.loading')}</Message>}
      {phase === 'missing' && <Message>{t('file.missing')}</Message>}
      {phase === 'failed' && (
        <Message>
          {t('file.failed', { error: reasonText(cause, t) })}
          <Button variant="outline" size="sm" onClick={() => { void document.sync() }}>{t('save.retry')}</Button>
        </Message>
      )}
      {phase === 'ready' && (
        <MarkdownEditor
          text={text}
          readOnly={readOnly}
          autoFocus={autoFocus}
          pictures={pictures}
          scrollRef={scrollRef}
          onChange={(text) => { document.edit(text) }}
          onSave={() => { saveNow(document) }}
          t={t}
        />
      )}
    </section>
  )
}

/** Whether the text has reached the disk. A conflict says so itself, above the text. */
export function SaveStatus({ document, t }: { document: OpenDocument; t: Translate }) {
  const { phase, save, cause } = useSyncExternalStore(document.subscribe, document.getSnapshot)
  if (phase !== 'ready' || save === 'conflict') return null
  const status = t(`save.${save}`, { error: save === 'failed' ? reasonText(cause, t) : '' })
  return (
    <span className="md-editor-status" data-save={save} role="status">
      <span title={save === 'failed' ? status : undefined}>{status}</span>
      {save === 'failed' && <button type="button" onClick={() => { saveNow(document) }}>{t('save.retry')}</button>}
    </span>
  )
}

export function Message({ children }: { children: ReactNode }) {
  return <div className="md-editor-message" role="status">{children}</div>
}

/** The outcome is in the document's state; there is nothing more to do about it here. */
function saveNow(document: OpenDocument): void {
  document.flush().catch(() => {})
}
