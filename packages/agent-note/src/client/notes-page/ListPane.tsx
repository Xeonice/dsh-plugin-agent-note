/** The list beside the note: the notes of one view, newest first, or the results of a search. */
import { useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react'
import {
  Button, IconAgentsOutlineRegular, IconChevronLeftOutlineRegular, IconChevronRightOutlineRegular, IconFolderCloseRegular, IconSearchOutlineRegular, Input,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { OpenDocument } from 'dsh-plugin-md-editor/client'
import type { NoteRow } from '../../both/contract.ts'
import { summaryOf } from '../../both/summary.ts'
import { NOTE_DRAG_TYPE } from './FolderList.tsx'
import { dateOf, shortDate, type NoteGroup } from './list.ts'
import type { Translate } from '../locales.ts'

/** The way from the user's own notes to those of agents, or back to where the user was. */
export type Crossing = { readonly count: number; readonly newest: NoteRow } | { readonly back: string }

export function ListPane({ title, head, crossing, groups, selected, document, query, searchLabel, placeOf, locale, onSearch, onCross, onSelect, onDelete, onMenu, onEmptyTrash, children, t }: {
  title: string
  /** The title as it is shown, with all lists there are. */
  head: ReactNode
  crossing: Crossing | undefined
  groups: readonly NoteGroup[]
  selected: string | undefined
  /** The open note, whose row follows what is being typed. */
  document: OpenDocument | undefined
  query: string
  searchLabel: string
  /** Where a note is kept, when the view itself does not say. */
  placeOf: (row: NoteRow) => string | undefined
  locale: string
  onSearch: (query: string) => void
  onCross: () => void
  onSelect: (row: NoteRow) => void
  onDelete: (row: NoteRow) => void
  onMenu: (row: NoteRow, x: number, y: number) => void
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
      {head}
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
        {crossing !== undefined && (
          <button type="button" className="agent-notes-crossing" onClick={onCross}>
            {'back' in crossing
              ? <><IconChevronLeftOutlineRegular size={16} /><strong>{crossing.back}</strong></>
              : (
                <>
                  <IconAgentsOutlineRegular size={16} />
                  <strong>{t('view.agents')}</strong>
                  <small>{crossing.count}</small>
                  <IconChevronRightOutlineRegular size={12} />
                  <span><time>{shortDate(dateOf(crossing.newest), now, locale)}</time>{' '}{crossing.newest.title || t('list.untitled')}</span>
                </>
              )}
          </button>
        )}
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
                  ? <OpenText row={row} document={document} searching={query.trim() !== ''} place={placeOf(row)} date={shortDate(dateOf(row), now, locale)} t={t} />
                  : <RowText title={row.title} snippet={row.snippet} row={row} place={placeOf(row)} date={shortDate(dateOf(row), now, locale)} t={t} />}
              </button>
            ))}
          </section>
        ))}
      </div>
    </section>
  )
}

/** The open note's row. It follows the text on screen, which the list learns about only after a save. */
function OpenText({ row, document, searching, place, date, t }: {
  row: NoteRow; document: OpenDocument; searching: boolean; place: string | undefined; date: string; t: Translate
}) {
  const { phase, text } = useSyncExternalStore(document.subscribe, document.getSnapshot)
  const summary = phase === 'ready' && !searching ? summaryOf(text) : row
  // An agent's note without text goes by its file name, which only the row has.
  return <RowText title={summary.title || (text.trim() === '' ? row.title : '')} snippet={summary.snippet} row={row} place={place} date={date} t={t} />
}

function RowText({ title, snippet, row, place, date, t }: {
  title: string; snippet: string; row: NoteRow; place: string | undefined; date: string; t: Translate
}) {
  return (
    <>
      <span>
        <strong>{title || t('list.untitled')}</strong>
        <NewsBadge waiting={row.waiting} changed={row.changed} t={t} />
        <time>{date}</time>
      </span>
      <span>{place !== undefined && <small><IconFolderCloseRegular size={12} />{place}</small>}<span>{snippet || t('list.noText')}</span></span>
    </>
  )
}

/** How much agents have left for the user to see to beside a note, or a dot when they have only changed it. */
export function NewsBadge({ waiting = 0, changed = false, t }: { waiting: number | undefined; changed: boolean | undefined; t: Translate }) {
  if (waiting === 0 && !changed) return null
  const label = waiting === 0 ? t('list.changed') : t('list.waiting', { count: waiting })
  return <b className="agent-notes-badge" role="img" title={label} aria-label={label}>{waiting === 0 ? null : waiting}</b>
}
