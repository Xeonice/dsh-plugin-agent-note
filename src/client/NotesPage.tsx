/** The notes page: folders, the notes in one of them, and the note being read or written. */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import {
  Button, IconChevronLeftOutlineRegular, IconEllipsisOutlineRegular, IconFolderCloseRegular, IconPinFillRegular, IconPinOutlineRegular,
  IconTrashOutlineRegular, IconUnarchiveOutlineRegular, IconWarningOutlineRegular, Menu, Modal, Toast, type MenuEntry,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { workspaceDisplayTitle } from '@deepseek-ai/dsh-api-workspace-controller/default-workspace'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { MINE, type NoteChange, type NoteList, type NoteRow } from '../shared.ts'
import { NoteConflictError, type NoteDocuments } from './document.ts'
import { FolderPane } from './FolderPane.tsx'
import { NoteApiError } from './io.ts'
import {
  TRASH, folderOf, folderView, groupByDate, inView, isMine, newNotePath, type Library, type NoteGroup, type Selection, type SelectionStore, type View,
} from './library.ts'
import { ListPane } from './ListPane.tsx'
import { en, type NoteKey } from './locales.ts'
import { Message, NoteView, useNoteDocument } from './NoteView.tsx'

export interface NotesPageInjected {
  documents: NoteDocuments
  library: Library
  select: (change: Partial<Selection>) => void
  follow: (changed: () => void) => () => void
  locale: () => string
  readonly hooks: { readonly library: Library; readonly selection: SelectionStore }
}

type NotesPageProps = PropsRuntime<'main'> & InjectFace<NotesPageInjected> & PropsLocale<'agentNote'>

interface Question {
  readonly title: string
  readonly text: string
  readonly answer: string
  readonly run: () => void
}

export function NotesPage({ documents, library, select, follow, locale, useLibrary, useSelection, t }: NotesPageProps) {
  const { list, query, found, error } = useLibrary(state => state)
  const { view, path, step } = useSelection(state => state)
  /** A new note without text: it has no file, so the list does not know it. */
  const [draft, setDraft] = useState<NoteRow>()
  const [menu, setMenu] = useState<{ readonly row: NoteRow; readonly x: number; readonly y: number }>()
  const [question, setQuestion] = useState<Question>()
  const [toast, setToast] = useState<{ readonly text: string; readonly undo?: () => void; readonly failed?: boolean; readonly id: number }>()
  const document = useNoteDocument(documents, path)

  useEffect(() => follow(() => {
    void library.refresh()
    documents.syncAll()
  }), [documents, follow, library])

  const searching = query.trim() !== ''
  const notes = useMemo(() => {
    const listed = list?.notes ?? []
    return draft === undefined || draft.path !== path || listed.some(row => row.path === draft.path) ? listed : [draft, ...listed]
  }, [draft, list, path])
  const shown = searching ? (found ?? []).filter(row => (row.deletedAt !== undefined) === (view === TRASH)) : notes.filter(row => inView(row, view))
  const current = notes.find(row => row.path === path)
  const groups = groupsOf(shown, searching && view !== TRASH, list, locale(), t)
  const ordered = groups.flatMap(group => group.rows)

  // Something is always open beside the list, as long as there is anything to open.
  const first = ordered[0]?.path
  const gone = useSyncExternalStore(document?.subscribe ?? subscribeNothing, () => document?.getSnapshot().phase === 'missing') && current === undefined
  useEffect(() => {
    if (searching || (path !== undefined && !gone)) return
    if (first !== undefined) select({ path: first })
    else if (path !== undefined) select({ path: undefined, step: 'list' })
  }, [first, gone, path, searching, select])

  const say = (text: string, options: { undo?: () => void; failed?: boolean } = {}): void => { setToast({ text, ...options, id: Date.now() }) }
  const attempt = (job: () => Promise<void>): void => {
    job().catch((cause: unknown) => {
      const known = cause instanceof NoteConflictError ? 'error.conflict' : cause instanceof NoteApiError ? `error.${cause.code}` : ''
      say(known in en ? t(known as NoteKey) : t('error.other', { error: cause instanceof Error ? cause.message : String(cause) }), { failed: true })
    })
  }
  /** What to open once `row` leaves the list. */
  const besides = (row: NoteRow): string | undefined => {
    const at = ordered.findIndex(item => item.path === row.path)
    return (ordered[at + 1] ?? ordered[at - 1])?.path
  }
  const open = (target: string | undefined): void => { select(target === undefined ? { path: undefined, step: 'list' } : { path: target }) }
  /** Make a change that takes `row` out of the list, with the next note already open by the time it is gone. */
  const takeOut = async (row: NoteRow, change: NoteChange): Promise<string | undefined> => {
    const next = besides(row)
    await documents.flush(row.path)
    if (row.path === path) open(next)
    try {
      return (await library.change(change)).path
    } catch (cause: unknown) {
      if (row.path === path) open(row.path)
      throw cause
    }
  }

  const move = (row: NoteRow, folder: string): void => {
    attempt(async () => {
      const change: NoteChange = { kind: 'move', path: row.path, folder }
      if (row.path !== path || !(searching || inView({ shelf: MINE, folder }, view))) await takeOut(row, change)
      else {
        await documents.flush(row.path)
        open((await library.change(change)).path)
      }
      if (row.shelf !== MINE) say(t('done.kept'))
    })
  }
  const trash = (row: NoteRow): void => {
    // Without text there is no file to delete.
    if (row === draft && document?.getSnapshot().text === '') { open(besides(row)); return }
    attempt(async () => {
      const trashed = await takeOut(row, { kind: 'trash', path: row.path })
      say(t('done.trashed'), {
        undo: () => { attempt(async () => { open((await library.change({ kind: 'restore', path: trashed ?? '' })).path) }) },
      })
    })
  }
  const restore = (row: NoteRow): void => { attempt(async () => { await takeOut(row, { kind: 'restore', path: row.path }) }) }
  const purge = (row: NoteRow): void => {
    setQuestion({
      title: t('trash.confirm', { name: row.title || t('list.untitled') }),
      text: t('trash.confirmText'),
      answer: t('note.purge'),
      run: () => { attempt(async () => { await takeOut(row, { kind: 'purge', paths: [row.path] }) }) },
    })
  }
  const emptyTrash = (rows: readonly NoteRow[]): void => {
    setQuestion({
      title: t('trash.confirmAll', { count: rows.length }),
      text: t('trash.confirmText'),
      answer: t('note.purge'),
      run: () => {
        attempt(async () => {
          open(undefined)
          await library.change({ kind: 'purge', paths: rows.map(row => row.path) })
        })
      },
    })
  }
  const remove = (row: NoteRow): void => { if (row.deletedAt === undefined) trash(row); else purge(row) }

  const create = (): void => {
    if (list === undefined) return
    const folder = folderOf(view)
    const target = newNotePath(list.library, folder, new Date())
    documents.begin(target)
    setDraft({ path: target, shelf: MINE, folder, title: '', snippet: '', updatedAt: Date.now(), pinned: false })
    library.search('')
    select({ view: isMine(view) ? view : MINE, path: target, step: 'note' })
  }

  const deleteFolder = (folder: string): void => {
    const target = folderView(folder)
    const inside = list?.notes.filter(row => row.deletedAt === undefined && row.shelf === MINE && `${row.folder}/`.startsWith(`${folder}/`)) ?? []
    const run = (): void => {
      attempt(async () => {
        await Promise.all(inside.map(row => documents.flush(row.path)))
        await library.change({ kind: 'deleteFolder', folder })
        if (view === target || view.startsWith(`${target}/`)) select({ view: MINE, path: undefined })
      })
    }
    if (inside.length === 0) run()
    else setQuestion({ title: t('folder.confirm', { name: folder }), text: t('folder.confirmText', { count: inside.length }), answer: t('note.delete'), run })
  }
  const renameFolder = (folder: string, name: string): void => {
    attempt(async () => {
      if (current?.shelf === MINE) await documents.flush(current.path)
      await library.change({ kind: 'renameFolder', folder, name })
      const renamed = [...folder.split('/').slice(0, -1), name].join('/')
      const at = (list?.library.length ?? 0) + 1
      if (current !== undefined && current.shelf === MINE && current.deletedAt === undefined && `${current.folder}/`.startsWith(`${folder}/`)) {
        open(current.path.slice(0, at) + renamed + current.path.slice(at + folder.length))
      }
      if (`${folderOf(view)}/`.startsWith(`${folder}/`)) select({ view: folderView(renamed + folderOf(view).slice(folder.length)) })
    })
  }

  const actionsOf = (row: NoteRow): MenuEntry[] => {
    if (row.deletedAt !== undefined) {
      return [
        { id: 'restore', label: t('note.restore'), icon: <IconUnarchiveOutlineRegular size={16} /> },
        { id: 'delete', label: t('note.purge'), icon: <IconTrashOutlineRegular size={16} />, danger: true },
      ]
    }
    const places = ['', ...list?.folders ?? []]
      .filter(folder => row.shelf !== MINE || folder !== row.folder)
      .map(folder => ({ id: `move:${folder}`, label: folder || t('view.mine') }))
    const moving = { label: t(row.shelf === MINE ? 'note.move' : 'note.keep'), icon: <IconFolderCloseRegular size={16} />, disabled: row === draft }
    return [
      { id: 'pin', label: t(row.pinned ? 'note.unpin' : 'note.pin'), icon: row.pinned ? <IconPinFillRegular size={16} /> : <IconPinOutlineRegular size={16} />, disabled: row === draft },
      // An agent's note has one place to go until the user makes folders.
      ...places.length === 0 ? [] : [row.shelf !== MINE && places.length === 1 ? { ...moving, id: 'move:' } : { ...moving, id: 'move', submenu: places }],
      { type: 'separator', id: 'line' },
      { id: 'delete', label: t('note.delete'), icon: <IconTrashOutlineRegular size={16} />, danger: true },
    ]
  }
  const act = (row: NoteRow, id: string): void => {
    setMenu(undefined)
    if (id === 'pin') attempt(async () => { await library.change({ kind: 'pin', path: row.path, pinned: !row.pinned }) })
    else if (id === 'restore') restore(row)
    else if (id === 'delete') remove(row)
    else if (id.startsWith('move:')) move(row, id.slice('move:'.length))
  }

  if (list === undefined) {
    return (
      <div className="agent-notes">
        <Message>
          {error === undefined ? t('note.loading') : t('list.failed', { error })}
          {error !== undefined && <Button variant="outline" size="sm" onClick={() => { void library.refresh() }}>{t('save.retry')}</Button>}
        </Message>
      </div>
    )
  }

  const nameOf = (target: View): string => {
    if (target === MINE) return t('view.all')
    if (target === TRASH) return t('view.trash')
    const workspace = list.workspaces.find(({ root }) => root === target)
    return workspace === undefined ? folderOf(target) : workspaceDisplayTitle(workspace.title, t('view.defaultWorkspace'))
  }
  const trashed = view === TRASH && !searching ? shown : []
  const place = current && (current.deletedAt === undefined ? current.shelf === MINE ? current.folder || t('view.mine') : `Agent · ${nameOf(current.shelf)}` : t('view.trash'))
  return (
    <div className="agent-notes" data-step={step}>
      <FolderPane
        list={list}
        view={searching ? undefined : view}
        onSelect={(target) => {
          library.search('')
          const [group] = groupsOf(notes.filter(row => inView(row, target)), false, list, locale(), t)
          select({ view: target, step: 'list', ...current !== undefined && inView(current, target) ? {} : { path: group?.rows[0]?.path } })
        }}
        onDropNote={(dropped, target) => {
          const row = notes.find(item => item.path === dropped)
          if (row === undefined || row === draft || row.deletedAt !== undefined || inView(row, target)) return
          if (target === TRASH) trash(row)
          else move(row, folderOf(target))
        }}
        folders={{
          create: (name) => { attempt(async () => { await library.change({ kind: 'createFolder', name }); select({ view: folderView(name), path: undefined }) }) },
          rename: renameFolder,
          delete: deleteFolder,
        }}
        t={t}
      />
      <ListPane
        title={nameOf(view)}
        groups={groups}
        selected={path}
        document={document}
        query={query}
        searchLabel={t(view === TRASH ? 'list.searchTrash' : 'list.search')}
        placeOf={row => row.shelf === MINE && row.folder !== '' && (searching || view === MINE) ? row.folder : view === TRASH && row.shelf !== MINE ? nameOf(row.shelf) : undefined}
        locale={locale()}
        onSearch={text => { library.search(text) }}
        onSelect={(row) => { select({ path: row.path, step: 'note' }) }}
        onDelete={remove}
        onMenu={(row, x, y) => { setMenu({ row, x, y }) }}
        onCreate={create}
        onBack={() => { select({ step: 'folders' }) }}
        onEmptyTrash={trashed.length === 0 ? undefined : () => { emptyTrash(trashed) }}
        t={t}
      >
        {searching ? found === undefined ? '' : t('list.noResults', { query: query.trim() }) : t('list.empty')}
      </ListPane>
      <div className="agent-notes-note">
        {document === undefined || path === undefined ? <Message>{path === undefined && t('note.none')}</Message> : (
          <NoteView
            key={path}
            document={document}
            readOnly={current?.deletedAt !== undefined}
            autoFocus={current !== undefined && current === draft}
            lead={(
              <>
                <button type="button" className="agent-note-icon agent-notes-to-list" title={t('list.back')} aria-label={t('list.back')} onClick={() => { select({ step: 'list' }) }}>
                  <IconChevronLeftOutlineRegular size={16} />
                </button>
                <span className="agent-notes-place" title={path}>{place}</span>
              </>
            )}
            actions={current && (
              <button type="button" className="agent-note-icon" aria-haspopup="menu" title={t('note.more')} aria-label={t('note.more')}
                onClick={(event) => {
                  const { right, bottom } = event.currentTarget.getBoundingClientRect()
                  setMenu({ row: current, x: right, y: bottom + 4 })
                }}>
                <IconEllipsisOutlineRegular size={16} />
              </button>
            )}
            t={t}
          />
        )}
      </div>
      <Menu
        open={menu !== undefined}
        contextual
        portal
        autoFocus
        anchor={null}
        {...menu && { anchorPoint: { x: menu.x, y: menu.y } }}
        items={menu === undefined ? [] : actionsOf(menu.row)}
        onSelect={(id) => { if (menu !== undefined) act(menu.row, id) }}
        onClose={() => { setMenu(undefined) }}
      />
      <Modal
        open={question !== undefined}
        onClose={() => { setQuestion(undefined) }}
        title={question?.title ?? ''}
        closeLabel={t('dialog.close')}
        description={question?.text ?? ''}
        footer={(
          <>
            <Button variant="outline" onClick={() => { setQuestion(undefined) }}>{t('dialog.cancel')}</Button>
            <Button variant="primary" data-modal-autofocus onClick={() => { setQuestion(undefined); question?.run() }}>{question?.answer}</Button>
          </>
        )}
      />
      {toast !== undefined && (
        <Toast
          key={toast.id}
          text={toast.text}
          {...toast.failed === true ? { icon: <IconWarningOutlineRegular size={16} />, holdMs: 6000 } : { tone: 'success' as const }}
          {...toast.undo && { actions: [{ label: t('done.undo'), onClick: () => { setToast(undefined); toast.undo?.() } }], holdMs: 5000 }}
          onDone={() => { setToast(undefined) }}
        />
      )}
    </div>
  )
}

const subscribeNothing = (): (() => void) => () => {}

/** Dates head a normal list. A search runs over every shelf, so there each shelf heads its own results. */
function groupsOf(rows: readonly NoteRow[], byShelf: boolean, list: NoteList | undefined, locale: string, t: NotesPageProps['t']): readonly NoteGroup[] {
  if (!byShelf) return groupByDate(rows, new Date(), locale, key => t(`date.${key}`))
  const shelves = [{ id: MINE, label: t('view.mine') }, ...(list?.workspaces ?? []).map(({ root, title }) => ({
    id: root, label: `Agent · ${workspaceDisplayTitle(title, t('view.defaultWorkspace'))}`,
  }))]
  return shelves.map(({ id, label }) => ({
    label,
    rows: rows.filter(row => row.shelf === id).sort((a, b) => b.updatedAt - a.updatedAt),
  })).filter(group => group.rows.length > 0)
}
