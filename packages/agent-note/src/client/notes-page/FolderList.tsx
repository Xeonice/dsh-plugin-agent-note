/** What stands above the notes: the title, and below it all lists there are, which the title folds away. */
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react'
import {
  IconAgentsOutlineRegular, IconChevronDownOutlineRegular, IconEditOutlineRegular, IconEllipsisOutlineRegular, IconFolderCloseRegular,
  IconListPenOutlineRegular, IconProjectAddOutlineRegular, IconTrashOutlineRegular, InlineEditor, Menu,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { MINE, type NoteList } from '../../both/contract.ts'
import { AGENTS, TRASH, folderOf, folderView, inView, isMine, type View } from './list.ts'
import type { Translate } from '../locales.ts'

/** What a dragged note is carried as. */
export const NOTE_DRAG_TYPE = 'application/x-agent-note'

export interface FolderActions {
  /** @param open whether to go to the new folder, which someone who has clicked something else does not want. */
  create: (name: string, open: boolean) => void
  rename: (folder: string, name: string) => void
  delete: (folder: string) => void
}

export function FolderList({ list, view, title, open, nameOf, onToggle, onSelect, onDropNote, onCreate, folders, t }: {
  list: NoteList
  /** Undefined while a search runs over all of them. */
  view: View | undefined
  /** What the notes below are, for a title without the lists. */
  title: string
  open: boolean
  nameOf: (view: View) => string
  onToggle: () => void
  onSelect: (view: View) => void
  onDropNote: (path: string, view: View) => void
  /** Start a new note. */
  onCreate: () => void
  folders: FolderActions
  t: Translate
}) {
  /** The folder being named: an existing one, or `''` for a new one. */
  const [naming, setNaming] = useState<{ readonly folder: string; readonly name: string }>()
  const [menu, setMenu] = useState<{ readonly folder: string; readonly x: number; readonly y: number }>()
  const [over, setOver] = useState<View>()
  /** A note is on its way. Over the title it unfolds the lists for as long as it is carried. */
  const [dragging, setDragging] = useState(false)
  const [sprung, setSprung] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  const rows = useRef<HTMLElement>(null)
  const unfolded = open || sprung

  useEffect(() => {
    const start = (event: globalThis.DragEvent): void => { setDragging(event.dataTransfer?.types.includes(NOTE_DRAG_TYPE) === true) }
    const end = (): void => {
      setDragging(false)
      setSprung(false)
      setOver(undefined)
    }
    document.addEventListener('dragstart', start)
    document.addEventListener('dragend', end)
    return () => {
      document.removeEventListener('dragstart', start)
      document.removeEventListener('dragend', end)
    }
  }, [])
  // With many folders, the open one may be further down.
  useEffect(() => { rows.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }) }, [unfolded, view])

  const finish = (name: string, byKey: boolean): void => {
    if (naming === undefined) return
    const run = (goesThere: boolean): void => {
      setNaming(undefined)
      if (name === '' || name === lastOf(naming.folder)) return
      if (naming.folder === '') folders.create(name, goesThere)
      else folders.rename(naming.folder, name)
    }
    const pressed = [...document.querySelectorAll(':active')].at(-1)
    if (pressed === undefined) run(true)
    // The press becomes a click only if what it is on stays in its place until then, and the click says where to go.
    else document.addEventListener('mouseup', () => { setTimeout(() => { run(pressed.closest('button, a, input, [contenteditable="true"]') === null) }) }, { once: true })
    if (byKey) requestAnimationFrame(() => { toggle.current?.focus() })
  }
  const nameField = naming !== undefined && (
    // Leaving the field keeps what was typed. A window that loses the focus leaves the field as it is.
    <div onBlur={(event) => { if (document.activeElement !== event.target) finish(naming.name.trim(), false) }}>
      <InlineEditor
        className="agent-notes-name"
        value={naming.name}
        label={t('folder.name')}
        onChange={(name) => { setNaming({ ...naming, name }) }}
        onSave={() => { finish(naming.name.trim(), true) }}
        onCancel={() => { finish('', true) }}
      />
    </div>
  )

  const entry = (target: View, icon: ReactNode, inside = false) => {
    const folder = folderOf(target)
    const openMenu = (x: number, y: number): void => { setMenu({ folder, x, y }) }
    return (
      <div
        key={target}
        className="agent-notes-folder"
        data-over={over === target || undefined}
        {...(isMine(target) || target === TRASH) && {
          onDragOver: (event: DragEvent) => {
            if (!event.dataTransfer.types.includes(NOTE_DRAG_TYPE)) return
            event.preventDefault()
            setOver(target)
          },
          onDragLeave: () => { setOver(undefined) },
          onDrop: (event: DragEvent) => {
            event.preventDefault()
            setOver(undefined)
            onDropNote(event.dataTransfer.getData(NOTE_DRAG_TYPE), target)
          },
        }}
        {...folder !== '' && {
          onContextMenu: (event) => {
            event.preventDefault()
            openMenu(event.clientX, event.clientY)
          },
        }}
      >
        <button
          type="button"
          className="agent-notes-row"
          data-inside={inside || undefined}
          aria-current={view === target || undefined}
          // Workspaces can have the same name.
          title={list.workspaces.some(({ root }) => root === target) ? target : undefined}
          onClick={() => { onSelect(target) }}
        >
          {icon}
          <span>{nameOf(target)}</span>
          <small>{list.notes.filter(row => inView(row, target)).length}</small>
        </button>
        {folder !== '' && (
          <button
            type="button"
            className="md-editor-icon"
            aria-label={t('folder.more')}
            aria-haspopup="menu"
            onClick={(event) => {
              const { left, bottom } = event.currentTarget.getBoundingClientRect()
              openMenu(left, bottom)
            }}
          >
            <IconEllipsisOutlineRegular size={16} />
          </button>
        )}
      </div>
    )
  }
  const showsAgents = view !== undefined && !isMine(view) && view !== TRASH

  return (
    <>
      <header className="agent-note-head" data-window-drag>
        <h2 className="agent-notes-title">
          <button
            ref={toggle}
            type="button"
            title={t(unfolded ? 'folder.hide' : 'folder.show')}
            aria-expanded={unfolded}
            data-drop={(dragging && !unfolded) || undefined}
            onDragEnter={(event) => { if (event.dataTransfer.types.includes(NOTE_DRAG_TYPE)) setSprung(true) }}
            onClick={onToggle}
          >
            <span>{unfolded ? t('panel') : title}</span>
            <IconChevronDownOutlineRegular size={12} />
          </button>
        </h2>
        {unfolded && (
          <button type="button" className="md-editor-icon" title={t('folder.new')} aria-label={t('folder.new')} onClick={() => { setNaming({ folder: '', name: '' }) }}>
            <IconProjectAddOutlineRegular size={16} />
          </button>
        )}
        <button type="button" className="md-editor-icon" title={t('list.new')} aria-label={t('list.new')} onClick={onCreate}>
          <IconEditOutlineRegular size={16} />
        </button>
      </header>
      {unfolded && (
        <nav ref={rows} className="agent-notes-folders" aria-label={t('panel')}>
          {entry(MINE, <IconListPenOutlineRegular size={16} />)}
          {list.folders.map(folder => naming?.folder === folder
            ? <div key={folderView(folder)}>{nameField}</div>
            : entry(folderView(folder), <IconFolderCloseRegular size={16} />, true))}
          {naming?.folder === '' && nameField}
          {entry(AGENTS, <IconAgentsOutlineRegular size={16} />)}
          {/* One workspace has the same notes as all of them. */}
          {showsAgents && list.workspaces.length > 1 && list.workspaces.map(({ root }) => entry(root, <IconFolderCloseRegular size={16} />, true))}
          {entry(TRASH, <IconTrashOutlineRegular size={16} />)}
        </nav>
      )}
      <Menu
        open={menu !== undefined}
        contextual
        portal
        autoFocus
        anchor={null}
        {...menu && { anchorPoint: { x: menu.x, y: menu.y } }}
        items={[
          { id: 'rename', label: t('folder.rename') },
          { id: 'delete', label: t('folder.delete'), icon: <IconTrashOutlineRegular size={16} />, danger: true },
        ]}
        onSelect={(id) => {
          setMenu(undefined)
          if (menu === undefined) return
          if (id === 'rename') setNaming({ folder: menu.folder, name: lastOf(menu.folder) })
          else folders.delete(menu.folder)
        }}
        onClose={() => { setMenu(undefined) }}
      />
    </>
  )
}

const lastOf = (folder: string): string => folder.split('/').at(-1) ?? ''
