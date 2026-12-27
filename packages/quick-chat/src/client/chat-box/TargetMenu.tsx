/** Which conversation the user writes to: the ones there are, or a new one. */
import { useState, useSyncExternalStore } from 'react'
import { IconChevronDownOutlineRegular, IconPlusOutlineRegular, Menu, type MenuEntry } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { workspaceDisplayTitle } from '@deepseek-ai/dsh-api-workspace-controller/default-workspace'
import type { ChatTranslate } from './words.ts'
import { conversationsOf, workspaceFor, type Talk } from '../sending/conversations.ts'
import type { Target } from '../../shared-with-plugins/client/outgoing.ts'

/** The user has more conversations than anyone would look through here. */
const MOST_RECENT = 10

export function TargetMenu({ talk, root, target, shownByDsh, disabled, onPick, t }: {
  talk: Talk
  /** Directory of the workspace that comes first. */
  root: string | undefined
  target: Target
  /** The conversation that dsh itself shows on the page. */
  shownByDsh: string | undefined
  /** While a message is on its way there. */
  disabled: boolean
  onPick: (target: Target) => void
  t: ChatTranslate
}) {
  const [open, setOpen] = useState(false)
  const sessions = useSyncExternalStore(talk.sessions.subscribe, talk.sessions.getSnapshot)
  const workspaces = useSyncExternalStore(talk.workspaces.subscribe, talk.workspaces.getSnapshot)
  const home = workspaceFor(root, sessions, workspaces)
  const nameOf = (id: string | undefined): string => {
    const workspace = workspaces.items.find(({ workspaceId }) => workspaceId === id)
    return workspace === undefined ? '' : workspaceDisplayTitle(workspace.title, t('view.defaultWorkspace'))
  }
  const newIn = (id: string | undefined): string => nameOf(id) === '' ? t('send.new') : t('send.newIn', { workspace: nameOf(id) })
  const others = workspaces.items.filter(({ workspaceId }) => workspaceId !== home)
  const current = 'session' in target ? target.session : undefined
  // The one it is now is there, and the one the user looks at, however long ago that was.
  const recent = conversationsOf(sessions, workspaces, root).filter(({ id }, at) => at < MOST_RECENT || id === current || id === shownByDsh)
  const items: MenuEntry[] = [
    { id: `new:${home ?? ''}`, label: newIn(home), icon: <IconPlusOutlineRegular size={16} /> },
    ...others.length === 0 ? [] : [{ id: 'others', label: t('send.workspace'), icon: <i />, submenu: others.map(({ workspaceId }) => ({ id: `new:${workspaceId}`, label: nameOf(workspaceId) })) }],
    ...recent.length === 0 ? [] : [{ type: 'separator' as const, id: 'line' }, { type: 'label' as const, id: 'recent', text: t('send.recent') }],
    ...recent.map(({ id, title, running }) => ({
      id: `to:${id}`,
      label: <span className="quick-chat-conversation"><span>{title}</span>{running && <i role="img" aria-label={t('send.running')} title={t('send.running')} />}</span>,
    })),
  ]
  const name = 'session' in target ? sessions.ids.flatMap(id => id === target.session ? sessions.byId[id]?.displayTitle ?? [] : [])[0] ?? ''
    : target.workspace === home ? t('send.new') : newIn(target.workspace)
  return (
    <Menu
      open={open && !disabled}
      portal
      side="top"
      listClassName="quick-chat-targets"
      anchor={(
        <button type="button" className="quick-chat-target" disabled={disabled} title={t('send.to', { name: 'session' in target ? name : newIn(target.workspace) })} aria-haspopup="menu" aria-expanded={open && !disabled} onClick={() => { setOpen(!open) }}>
          <span>{name}</span>
          <IconChevronDownOutlineRegular size={12} />
        </button>
      )}
      items={items}
      selectedId={'session' in target ? `to:${target.session}` : `new:${target.workspace ?? ''}`}
      onSelect={(id) => {
        setOpen(false)
        onPick(id.startsWith('to:') ? { session: id.slice('to:'.length) } : { workspace: id.slice('new:'.length) || undefined })
      }}
      onClose={() => { setOpen(false) }}
    />
  )
}
