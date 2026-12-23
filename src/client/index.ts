/** Browser half: the notes page, the note tab in the right sidebar, and the review panel in the composer. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import { IconListPenOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-user-questions/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { sessionFileAddress } from '@deepseek-ai/dsh-util-workspace-path'
import css from './style.css'
import { parseNoteAddress } from './address.ts'
import { NoteDocuments } from './document.ts'
import { noteApi, noteIo } from './io.ts'
import { Library, SelectionStore } from './library.ts'
import { en, zh, type NoteKey } from './locales.ts'
import { NotesPage, type NotesPageInjected } from './NotesPage.tsx'
import { NoteTab, type NoteTabInjected } from './NoteTab.tsx'
import { ReviewPanel, selectReview, type ReviewPanelInjected } from './ReviewPanel.tsx'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    agentNote: NoteKey
  }
}

const ID = 'dsh-plugin-agent-note'
const NS = 'agentNote'
const PANEL = 'agent-notes' as MainPanelId

export const inject = ['slots', 'locale', 'resources', 'sidebarRight', 'sidebarRightTabs', 'uiConversation']

export function apply(ctx: Context): void {
  const documents = new NoteDocuments(noteIo)
  /** Set while the notes page is part of this dsh. */
  let openPage: ((path: string) => void) | undefined

  ctx.effect(() => {
    const style = document.createElement('style')
    style.dataset.plugin = ID
    style.textContent = css
    document.head.append(style)
    return () => { style.remove() }
  }, 'agent-note: styles')

  ctx.effect(() => {
    const save = (): void => { documents.flushAll() }
    window.addEventListener('pagehide', save)
    return () => {
      window.removeEventListener('pagehide', save)
      save()
    }
  }, 'agent-note: save on leave')

  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'agent-note: copy')

  ctx.effect(() => ctx.sidebarRightTabs.register({
    id: ID,
    kind: 'agent-note',
    patterns: ['*.md'],
    canOpen: address => parseNoteAddress(address) !== undefined,
    title: address => parseNoteAddress(address)?.name ?? '',
  }), 'agent-note: tab type')

  ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab',
    key: ID,
    locale: NS,
    inject: (): NoteTabInjected => ({ documents, locate: noteApi.locate, openPage: () => openPage }),
  }, NoteTab))

  ctx.slots.inject('conversation.composer', () => ctx.slots.register({
    name: 'conversation.composer',
    // Ahead of the generic question card, which stays the fallback when this half is not loaded.
    priority: -1,
    locale: NS,
    select: selectReview,
    inject: (sessionId: SessionId): ReviewPanelInjected => ({
      documents,
      openNote: (path) => { ctx.sidebarRight.openResource(sessionFileAddress(sessionId, path)) },
      hooks: { sidebarMounted: ctx.sidebarRight.mounted },
    }),
  }, ReviewPanel))

  // A dsh without the main layout still gets the tab and the review panel.
  ctx.inject(['layout'], (ctx) => {
    const library = new Library(noteApi)
    const selection = new SelectionStore()
    const t = ctx.locale.bind(NS)

    ctx.slots.inject('main', () => ctx.slots.register({
      name: 'main',
      key: PANEL,
      locale: NS,
      inject: (): NotesPageInjected => ({
        documents,
        library,
        select: selection.select,
        follow: noteApi.follow,
        locale: () => ctx.locale.getSnapshot().active,
        hooks: { library, selection },
      }),
    }, NotesPage))

    ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
      name: 'sidebar.panellist',
      id: PANEL,
      order: 5,
      locale: NS,
      label: () => t('panel'),
    }, IconListPenOutlineRegular))

    // dsh forgets the open panel on reload. This runs after the panel is registered, as opening it requires.
    ctx.slots.inject('main', () => {
      openPage = (path) => {
        selection.select({ view: parseWorkspace(path), path, step: 'note' })
        ctx.layout.selectPanel(PANEL)
      }
      if (sessionStorage.getItem(PANEL) !== null) ctx.layout.selectPanel(PANEL)
      const stop = ctx.layout.panelInfo.subscribe(() => {
        if (ctx.layout.panelInfo.getSnapshot().activePanelId === PANEL) sessionStorage.setItem(PANEL, '')
        else sessionStorage.removeItem(PANEL)
      })
      return () => {
        openPage = undefined
        stop()
      }
    })
  })
}

/** Root of the workspace an agent's note is in. */
function parseWorkspace(path: string): string {
  return path.replace(/[\\/]\.dsh[\\/]notes[\\/][^\\/]+$/, '')
}
