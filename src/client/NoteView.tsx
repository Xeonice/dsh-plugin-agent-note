/** One open note under its header. Used by the page and the sidebar tab. */
import type { ReactNode } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { DocumentView, SaveStatus, type OpenDocument, type Pictures } from 'dsh-plugin-md-editor/client'
import type { Translate } from './locales.ts'

export function NoteView({ document, pictures, autoFocus = false, onRestore, lead, actions, t }: {
  document: OpenDocument
  pictures: Pictures
  autoFocus?: boolean
  /** Present for a deleted note, which is read-only until then. */
  onRestore?: (() => void) | undefined
  /** What the header starts and ends with. */
  lead?: ReactNode
  actions?: ReactNode
  t: Translate
}) {
  const readOnly = onRestore !== undefined
  return (
    <DocumentView
      document={document}
      pictures={pictures}
      readOnly={readOnly}
      autoFocus={autoFocus}
      header={(
        <header className="agent-note-head" data-window-drag>
          {lead}
          {!readOnly && <SaveStatus document={document} t={t} />}
          {actions}
        </header>
      )}
      notice={readOnly ? <>{t('note.readOnly')}<Button variant="outline" size="sm" onClick={onRestore}>{t('note.restore')}</Button></> : undefined}
      t={t}
    />
  )
}
