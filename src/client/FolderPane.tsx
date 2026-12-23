/** The first pane: the user's folders, the workspaces whose agents keep notes, and the trash. */
import { useState, type DragEvent, type ReactNode } from 'react'
import {
  IconAgentsOutlineRegular, IconEllipsisOutlineRegular, IconFolderCloseRegular, IconListPenOutlineRegular, IconProjectAddOutlineRegular,
  IconTrashOutlineRegular, InlineEditor, Menu,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { workspaceDisplayTitle } from '@deepseek-ai/dsh-api-workspace-controller/default-workspace'
import { MINE, type NoteList } from '../shared.ts'
import { TRASH, folderView, inView, type View } from './library.ts'
import type { Translate } from './locales.ts'

/** What a dragged note is carried as. */
export const NOTE_DRAG_TYPE = 'application/x-agent-note'

export interface FolderActions {
  create: (name: string) => void
  rename: (folder: string, name: string) => void
  delete: (folder: string) => void
}

export function FolderPane({ list, view, onSelect, onDropNote, folders, t }: {
  list: NoteList
  /** Undefined while a search runs over all of them. */
  view: View | undefined
  onSelect: (view: View) => void
  onDropNote: (path: string, view: View) => void
  folders: FolderActions
  t: Translate
}) {
  /** The folder being named: an existing one, or `''` for a new one. */
  const [naming, setNaming] = useState<{ readonly folder: string; readonly name: string }>()
  const [menu, setMenu] = useState<{ readonly folder: string; readonly x: number; readonly y: number }>()
  const [over, setOver] = useState<View>()
  const count = (target: View): number => list.notes.filter(row => inView(row, target)).length

  const nameField = naming !== undefined && (
    <InlineEditor
      className="agent-notes-name"
      value={naming.name}
      label={t('folder.name')}
      onChange={(name) => { setNaming({ ...naming, name }) }}
      onSave={() => {
        const name = naming.name.trim()
        setNaming(undefined)
        if (naming.folder === '') { if (name !== '') folders.create(name) }
        else if (name !== lastOf(naming.folder)) folders.rename(naming.folder, name)
      }}
      onCancel={() => { setNaming(undefined) }}
    />
  )
  const entry = (target: View, icon: ReactNode, label: string, options: { title?: string; drop?: boolean; menu?: boolean } = {}) => (
    <div
      key={target}
      className="agent-notes-folder"
      data-over={over === target || undefined}
      {...options.drop === true && {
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
      onContextMenu={(event) => {
        if (options.menu !== true) return
        event.preventDefault()
        setMenu({ folder: target.slice(MINE.length + 1), x: event.clientX, y: event.clientY })
      }}
    >
      <button type="button" className="agent-notes-row" aria-current={view === target || undefined} title={options.title} onClick={() => { onSelect(target) }}>
        {icon}
        <span>{label}</span>
        <small>{count(target)}</small>
      </button>
      {options.menu === true && (
        <button
          type="button"
          className="agent-note-icon"
          aria-label={t('folder.more')}
          aria-haspopup="menu"
          onClick={(event) => {
            const { left, bottom } = event.currentTarget.getBoundingClientRect()
            setMenu({ folder: target.slice(MINE.length + 1), x: left, y: bottom })
          }}
        >
          <IconEllipsisOutlineRegular size={16} />
        </button>
      )}
    </div>
  )

  return (
    <nav className="agent-notes-folders" aria-label={t('panel')}>
      <header className="agent-note-head" data-window-drag>
        <h1>{t('panel')}</h1>
        <button type="button" className="agent-note-icon" title={t('folder.new')} aria-label={t('folder.new')} onClick={() => { setNaming({ folder: '', name: '' }) }}>
          <IconProjectAddOutlineRegular size={16} />
        </button>
      </header>
      <div className="agent-notes-scroll">
        <h2>{t('view.mine')}</h2>
        {entry(MINE, <IconListPenOutlineRegular size={16} />, t('view.all'), { drop: true })}
        {list.folders.map(folder => naming?.folder === folder
          ? <div key={folderView(folder)}>{nameField}</div>
          : entry(folderView(folder), <IconFolderCloseRegular size={16} />, folder, { drop: true, menu: true }))}
        {naming?.folder === '' && nameField}
        <h2>{t('view.agents')}</h2>
        {list.workspaces.length === 0
          ? <p className="agent-note-hint">{t('view.agentsHint')}</p>
          : list.workspaces.map(({ root, title }) => entry(root, <IconAgentsOutlineRegular size={16} />, workspaceDisplayTitle(title, t('view.defaultWorkspace')), { title: root }))}
        <hr />
        {entry(TRASH, <IconTrashOutlineRegular size={16} />, t('view.trash'), { drop: true })}
      </div>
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
    </nav>
  )
}

const lastOf = (folder: string): string => folder.split('/').at(-1) ?? ''
