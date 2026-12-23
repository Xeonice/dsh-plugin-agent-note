/** The second pane: the notes of one view, newest first, or the results of a search. */
import { useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react'
import {
  Button, IconChevronLeftOutlineRegular, IconEditOutlineRegular, IconFolderCloseRegular, IconSearchOutlineRegular, Input,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { NoteRow } from '../shared.ts'
import { summaryOf } from '../summary.ts'
import type { NoteDocument } from './document.ts'
import { NOTE_DRAG_TYPE } from './FolderPane.tsx'
import { dateOf, shortDate, type NoteGroup } from './library.ts'
import type { Translate } from './locales.ts'

export function ListPane({ title, groups, selected, document, query, searchLabel, placeOf, locale, onSearch, onSelect, onDelete, onMenu, onCreate, onBack, onEmptyTrash, children, t }: {
  title: string
  groups: readonly NoteGroup[]
  selected: string | undefined
  /** The open note, whose row follows what is being typed. */
  document: NoteDocument | undefined
  query: string
  searchLabel: string
  /** Where a note is kept, when the view itself does not say. */
  placeOf: (row: NoteRow) => string | undefined
  locale: string
  onSearch: (query: string) => void
  onSelect: (row: NoteRow) => void
  onDelete: (row: NoteRow) => void
  onMenu: (row: NoteRow, x: number, y: number) => void
  onCreate: () => void
  onBack: () => void
  /** Present in a trash that holds something. */
  onEmptyTrash: (() => void) | undefined
  /** Shown instead of an empty list. */
  children: ReactNode
  t: Translate
}) {
  const now = new Date()
  const rows = groups.flatMap(group => group.rows)
  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    const list = event.currentTarget
    const focus = (row: NoteRow | undefined): void => { if (row !== undefined) list.querySelector<HTMLElement>(`[data-path="${CSS.escape(row.path)}"]`)?.focus() }
    const at = rows.findIndex(row => row.path === (event.target as Element).closest<HTMLElement>('[data-path]')?.dataset.path)
    const row = rows[at]
    if (row === undefined) return
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      // The row goes away with the focus, unless the user is asked first.
      if (row.deletedAt === undefined) focus(rows[at + 1] ?? rows[at - 1])
      onDelete(row)
      return
    }
    const next = event.key === 'ArrowDown' ? rows[at + 1] : event.key === 'ArrowUp' ? rows[at - 1] : undefined
    if (next === undefined) return
    event.preventDefault()
    onSelect(next)
    focus(next)
  }
  return (
    <section className="agent-notes-list" aria-label={title}>
      <header className="agent-note-head" data-window-drag>
        <button type="button" className="agent-note-icon agent-notes-to-folders" title={t('view.back')} aria-label={t('view.back')} onClick={onBack}>
          <IconChevronLeftOutlineRegular size={16} />
        </button>
        <h2 title={title}>{title}</h2>
        <button type="button" className="agent-note-icon" title={t('list.new')} aria-label={t('list.new')} onClick={onCreate}>
          <IconEditOutlineRegular size={16} />
        </button>
      </header>
      <div className="agent-notes-search">
        <Input
          type="search"
          icon={<IconSearchOutlineRegular size={16} />}
          value={query}
          placeholder={searchLabel}
          aria-label={searchLabel}
          onChange={(event) => { onSearch(event.target.value) }}
        />
      </div>
      {onEmptyTrash !== undefined && (
        <div className="agent-notes-search"><Button size="sm" variant="outline" onClick={onEmptyTrash}>{t('trash.empty')}</Button></div>
      )}
      <div className="agent-notes-scroll" onKeyDown={onKeyDown}>
        {rows.length === 0 ? <p className="agent-note-hint">{children}</p> : groups.map(group => (
          <section key={group.label}>
            <h3>{group.label}</h3>
            {group.rows.map(row => (
              <button
                key={row.path}
                type="button"
                className="agent-notes-item"
                data-path={row.path}
                aria-current={row.path === selected || undefined}
                draggable
                onDragStart={(event) => {
                  event.dataTransfer.setData(NOTE_DRAG_TYPE, row.path)
                  event.dataTransfer.effectAllowed = 'move'
                }}
                onClick={() => { onSelect(row) }}
                onContextMenu={(event) => {
                  event.preventDefault()
                  onMenu(row, event.clientX, event.clientY)
                }}
              >
                {row.path === selected && document !== undefined
                  ? <OpenText row={row} document={document} searching={query.trim() !== ''} now={now} locale={locale} t={t} />
                  : <RowText title={row.title} snippet={row.snippet} date={shortDate(dateOf(row), now, locale)} t={t} />}
                {placeOf(row) !== undefined && <small><IconFolderCloseRegular size={12} />{placeOf(row)}</small>}
              </button>
            ))}
          </section>
        ))}
      </div>
    </section>
  )
}

/** The open note's row. It follows the text on screen, which the list learns about only after a save. */
function OpenText({ row, document, searching, now, locale, t }: {
  row: NoteRow; document: NoteDocument; searching: boolean; now: Date; locale: string; t: Translate
}) {
  const { phase, text } = useSyncExternalStore(document.subscribe, document.getSnapshot)
  const summary = phase === 'ready' && !searching ? summaryOf(text) : row
  // An agent's note without text goes by its file name, which only the row has.
  return <RowText title={summary.title || (text.trim() === '' ? row.title : '')} snippet={summary.snippet} date={shortDate(dateOf(row), now, locale)} t={t} />
}

function RowText({ title, snippet, date, t }: { title: string; snippet: string; date: string; t: Translate }) {
  return (
    <>
      <strong>{title || t('list.untitled')}</strong>
      <span><time>{date}</time>{snippet || t('list.noText')}</span>
    </>
  )
}
