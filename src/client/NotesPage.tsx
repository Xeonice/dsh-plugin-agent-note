/** The notes page: a list of notes, and the one being read or written. */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  Button, IconChevronDownOutlineRegular, IconChevronLeftOutlineRegular, IconEditOutlineRegular, IconEllipsisOutlineRegular, IconFolderCloseRegular,
  IconPinFillRegular, IconPinOutlineRegular, IconTrashOutlineRegular, IconUnarchiveOutlineRegular, IconWarningOutlineRegular, Menu, Modal, Toast,
  type MenuEntry,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { workspaceDisplayTitle } from '@deepseek-ai/dsh-api-workspace-controller/default-workspace'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { MINE, type NoteChange, type NoteList, type NoteRow } from '../shared.ts'
import type { NoteDocuments } from './document.ts'
import { Glyph } from './editor/BlockIcon.tsx'
import type { NotePictures } from './editor/pictures.ts'
import { failureText } from './failure.ts'
import { FolderList } from './FolderList.tsx'
import {
  AGENTS, TRASH, folderOf, folderView, groupByDate, inView, isMine, newNotePath, type Library, type NoteGroup, type Selection, type SelectionStore,
  type View,
} from './library.ts'
import { ListPane, type Crossing } from './ListPane.tsx'
import { Message, NoteView, useNoteDocument } from './NoteView.tsx'

export interface NotesPageInjected {
  documents: NoteDocuments
  picturesOf: (path: string) => NotePictures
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

export function NotesPage({ documents, picturesOf, library, select, follow, locale, useLibrary, useSelection, t }: NotesPageProps) {
  const { list, query, found, error } = useLibrary(state => state)
  const { view, path, step, listHidden, foldersHidden, left } = useSelection(state => state)
  /** A new note without text: it has no file, so the list does not know it. */
  const [draft, setDraft] = useState<NoteRow>()
  const [menu, setMenu] = useState<{ readonly row: NoteRow; readonly x: number; readonly y: number; readonly inHeader?: boolean }>()
  const [question, setQuestion] = useState<Question>()
  const [toast, setToast] = useState<{ readonly text: string; readonly undo?: () => void; readonly failed?: boolean; readonly id: number }>()
  const document = useNoteDocument(documents, path)
  const pictures = useMemo(() => path === undefined ? undefined : picturesOf(path), [path, picturesOf])

  useEffect(() => follow(() => {
    void library.refresh()
    documents.syncAll()
  }), [documents, follow, library])

  /** What is shown by the time a change is done. */
  const now = useRef({ view, path })
  now.current = { view, path }
  const beside = useRef<HTMLDivElement>(null)

  // The open list can go away behind the page: a folder renamed on disk, a workspace that was deleted.
  const isListed = list === undefined || [MINE, AGENTS, TRASH, ...list.folders.map(folderView), ...list.workspaces.map(({ root }) => root)].includes(view)
  useEffect(() => {
    if (!isListed) select({ view: isMine(view) ? MINE : AGENTS, path: undefined })
  }, [isListed, select, view])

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
    job().catch((cause: unknown) => { say(failureText(cause, t), { failed: true }) })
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

  /** @param follow to stay with the open note where it goes, instead of with the list it leaves. */
  const move = (row: NoteRow, folder: string, follow = false): void => {
    attempt(async () => {
      const change: NoteChange = { kind: 'move', path: row.path, folder }
      const stays = searching || inView({ shelf: MINE, folder }, view)
      if (row.path !== path || !(stays || follow)) await takeOut(row, change)
      else {
        await documents.flush(row.path)
        select({ path: (await library.change(change)).path, ...!stays && { view: folderView(folder) } })
        // The menu it was chosen from belonged to the note where it was.
        if (follow) requestAnimationFrame(() => { beside.current?.querySelector<HTMLElement>('button.agent-notes-place')?.focus() })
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
  /** Restore the open note to go on with it, which leaves the trash. */
  const resume = (row: NoteRow): void => {
    attempt(async () => {
      const restored = (await library.change({ kind: 'restore', path: row.path })).path
      library.search('')
      // Its folder may only now be there again, so the list of all notes it is.
      select({ view: row.shelf === MINE ? MINE : AGENTS, path: restored })
    })
  }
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
      const shown = notes.find(row => row.path === now.current.path)
      const moved = shown !== undefined && shown.shelf === MINE && shown.deletedAt === undefined && `${shown.folder}/`.startsWith(`${folder}/`)
        ? shown.path.slice(0, at) + renamed + shown.path.slice(at + folder.length)
        : now.current.path
      const inside = folderOf(now.current.view)
      select({ path: moved })
      // Until the list knows the new name, the page would take the folder for gone.
      await library.refresh()
      if (`${inside}/`.startsWith(`${folder}/`)) select({ view: folderView(renamed + inside.slice(folder.length)), path: moved })
    })
  }

  const placesFor = (row: NoteRow): MenuEntry[] => row === draft || row.deletedAt !== undefined ? [] : ['', ...list?.folders ?? []]
    .filter(folder => row.shelf !== MINE || folder !== row.folder)
    .map(folder => ({ id: `move:${folder}`, label: folder || t('view.mine') }))
  const actionsOf = (row: NoteRow, inHeader: boolean): MenuEntry[] => {
    if (row.deletedAt !== undefined) {
      return [
        { id: 'restore', label: t('note.restore'), icon: <IconUnarchiveOutlineRegular size={16} /> },
        { id: 'delete', label: t('note.purge'), icon: <IconTrashOutlineRegular size={16} />, danger: true },
      ]
    }
    // The header has the place itself for that.
    const places = inHeader ? [] : placesFor(row)
    const moving = { label: t(row.shelf === MINE ? 'note.move' : 'note.keep'), icon: <IconFolderCloseRegular size={16} /> }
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
    if (target === MINE) return t('view.mine')
    if (target === AGENTS) return t('view.agents')
    if (target === TRASH) return t('view.trash')
    const workspace = list.workspaces.find(({ root }) => root === target)
    return workspace === undefined ? folderOf(target) : workspaceDisplayTitle(workspace.title, t('view.defaultWorkspace'))
  }
  const written = notes.filter(row => inView(row, AGENTS))
  const newest = written.reduce<NoteRow | undefined>((last, row) => last === undefined || row.updatedAt > last.updatedAt ? row : last, undefined)
  const show = (target: View): void => {
    library.search('')
    const rows = notes.filter(row => inView(row, target))
    const [group] = groupsOf(rows, false, list, locale(), t)
    // What is open, what was when the user left, what an agent has just written, or else the first one.
    const next = [current?.path, target === left?.view ? left.path : undefined, target === AGENTS ? newest?.path : undefined].find(known => rows.some(row => row.path === known))
    select({ view: target, step: 'list', path: next ?? group?.rows[0]?.path })
  }
  const trashed = view === TRASH && !searching ? shown : []
  const place = current && (current.deletedAt === undefined ? current.shelf === MINE ? current.folder || t('view.mine') : `Agent · ${nameOf(current.shelf)}` : t('view.trash'))
  const places = current === undefined ? [] : placesFor(current)
  const title = searching && view !== TRASH ? t('list.results') : nameOf(view)
  // Without a note there is nothing to hide the list for, and nowhere to bring it back from.
  const isAlone = listHidden === true && path !== undefined

  const home = left !== undefined && list.folders.includes(folderOf(left.view)) ? left.view : MINE
  // The folders have a row for the same.
  const crossing: Crossing | undefined = searching || foldersHidden !== true ? undefined
    : !isMine(view) ? { back: nameOf(home) }
    : newest && { count: written.length, newest }
  return (
    <div className="agent-notes" data-step={path === undefined ? 'list' : step} data-alone={isAlone || undefined}>
      <ListPane
        title={title}
        head={(
          <FolderList
            list={list}
            view={searching ? undefined : view}
            title={title}
            open={foldersHidden !== true}
            nameOf={nameOf}
            onToggle={() => { select({ foldersHidden: foldersHidden !== true }) }}
            onSelect={show}
            onCreate={create}
            onDropNote={(dropped, target) => {
              const row = notes.find(item => item.path === dropped)
              if (row === undefined || row === draft || row.deletedAt !== undefined) return
              if (target === TRASH) trash(row)
              else if (row.shelf !== MINE || row.folder !== folderOf(target)) move(row, folderOf(target))
            }}
            folders={{
              create: (name, goesThere) => {
                attempt(async () => {
                  await library.change({ kind: 'createFolder', name })
                  await library.refresh()
                  if (goesThere) show(folderView(name))
                })
              },
              rename: renameFolder,
              delete: deleteFolder,
            }}
            t={t}
          />
        )}
        crossing={crossing}
        onCross={() => { show(isMine(view) ? AGENTS : home) }}
        groups={groups}
        selected={path}
        document={document}
        query={query}
        searchLabel={t(view === TRASH ? 'list.searchTrash' : 'list.search')}
        placeOf={row => row.shelf === MINE ? searching || view === MINE ? row.folder || undefined : undefined
          : view === TRASH || (view === AGENTS && !searching && list.workspaces.length > 1) ? nameOf(row.shelf) : undefined}
        locale={locale()}
        onSearch={text => { library.search(text) }}
        onSelect={(row) => { select({ path: row.path, step: 'note' }) }}
        onDelete={remove}
        onMenu={(row, x, y) => { setMenu({ row, x, y }) }}
        onEmptyTrash={trashed.length === 0 ? undefined : () => { emptyTrash(trashed) }}
        t={t}
      >
        {searching ? found === undefined ? '' : t('list.noResults', { query: query.trim() }) : t(isMine(view) || view === TRASH ? 'list.empty' : 'view.agentsHint')}
      </ListPane>
      <div className="agent-notes-note" ref={beside}>
        {document === undefined || pictures === undefined ? <Message>{path === undefined && t('note.none')}</Message> : (
          <NoteView
            key={path}
            document={document}
            pictures={pictures}
            autoFocus={current !== undefined && current === draft}
            onRestore={current?.deletedAt === undefined ? undefined : () => { resume(current) }}
            lead={(
              <>
                <button type="button" className="agent-note-icon agent-notes-to-list" title={t('list.back')} aria-label={t('list.back')} onClick={() => { select({ step: 'list' }) }}>
                  <IconChevronLeftOutlineRegular size={16} />
                </button>
                <button type="button" className="agent-note-icon agent-notes-beside" title={t(isAlone ? 'list.show' : 'list.hide')} aria-label={t(isAlone ? 'list.show' : 'list.hide')}
                  onClick={() => { select({ listHidden: !isAlone }) }}>
                  <Glyph draw="M3.5 3h9A1.5 1.5 0 0 1 14 4.5v7a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5v-7A1.5 1.5 0 0 1 3.5 3M7 3v10M4.2 6h.6M4.2 8.3h.6" />
                </button>
                {isAlone && (
                  <button type="button" className="agent-note-icon agent-notes-beside" title={t('list.new')} aria-label={t('list.new')} onClick={create}>
                    <IconEditOutlineRegular size={16} />
                  </button>
                )}
                {current === undefined || places.length === 0 ? <span className="agent-notes-place" title={path}>{place}</span> : (
                  <PlaceMenu place={place ?? ''} path={current.path} label={t('note.move')} items={places} onSelect={(id) => { move(current, id.slice('move:'.length), true) }} />
                )}
              </>
            )}
            actions={current && (
              <button type="button" className="agent-note-icon" aria-haspopup="menu" title={t('note.more')} aria-label={t('note.more')}
                onClick={(event) => {
                  const { right, bottom } = event.currentTarget.getBoundingClientRect()
                  setMenu({ row: current, x: right, y: bottom + 4, inHeader: true })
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
        items={menu === undefined ? [] : actionsOf(menu.row, menu.inHeader === true)}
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

/** Where the open note is kept, and where else it could go. It closes with the note, which the page may change by itself. */
function PlaceMenu({ place, path, label, items, onSelect }: {
  place: string; path: string; label: string; items: readonly MenuEntry[]; onSelect: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <Menu
      open={open}
      portal
      anchor={(
        <button type="button" className="agent-notes-place" title={`${label}…\n${path}`} aria-haspopup="menu" aria-expanded={open} onClick={() => { setOpen(!open) }}>
          <span>{place}</span>
          <IconChevronDownOutlineRegular size={12} />
        </button>
      )}
      items={[{ type: 'label', id: 'label', text: label }, ...items]}
      onSelect={(id) => {
        setOpen(false)
        onSelect(id)
      }}
      onClose={() => { setOpen(false) }}
    />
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
