/** Browser half: puts notes together from the editor and the box to write to an agent in. The notes page, the note tab in the right sidebar, and what conversations show of notes. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import { IconListPenOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import { OpenDocuments, addStyles, copy, saveOnLeave } from 'dsh-plugin-md-editor/client'
import css from './client/style.css'
import { parseNoteAddress, type NoteAddress } from './client/sidebar-tab/address.ts'
import { noteApi, notePictures, openNoteIo } from './client/api.ts'
import { Library } from './client/library.ts'
import { SelectionStore, viewFor } from './client/notes-page/list.ts'
import { en, zh, type NoteKey } from './client/locales.ts'
import { NotesPage, type NotesPageInjected } from './client/notes-page/NotesPage.tsx'
import { PANEL } from './client/notes-page/panel.ts'
import { shownChanges } from './client/open-note/shown-changes.ts'
import { NoteTab, NoteTabTitle, type NoteTabInjected, type NoteTabTitleInjected } from './client/sidebar-tab/NoteTab.tsx'
import { registerTalk } from './client/talk-slots.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    agentNote: NoteKey
  }
}

const ID = 'dsh-plugin-agent-note'
const NS = 'agentNote'

// With either of the first two switched off, the Host half stops as well, and what is on this page would find nobody there.
export const inject = ['mdEditor', 'quickChat', 'slots', 'locale', 'resources', 'sidebarRightTabs']

export function apply(ctx: Context): void {
  const { quickChat } = ctx
  const library = new Library(noteApi)
  const documents = new OpenDocuments(path => openNoteIo(path, library.refresh, shownChanges))
  const noteAt = (address: string): NoteAddress | undefined => parseNoteAddress(address, library.getSnapshot().list)
  /** Set while the notes page is part of this dsh. */
  let openPage: ((path: string) => void) | undefined

  // Which files are notes of the user's is known for sure once the Host has said where these are.
  void library.refresh()
  ctx.effect(() => addStyles(ID, css), 'agent-note: styles')
  ctx.effect(() => saveOnLeave(documents, 'agent-notes.unsaved'), 'agent-note: save on leave')
  // The editor speaks through the same `t`, so it can say "note" where it would say "file".
  ctx.effect(() => ctx.locale.register(NS, { zh: { ...copy.zh, ...zh }, en: { ...copy.en, ...en } }), 'agent-note: copy')

  registerTalk(ctx, {
    api: noteApi,
    openNote: () => openPage,
    library,
  })

  ctx.effect(() => ctx.sidebarRightTabs.register({
    id: ID,
    kind: 'agent-note',
    patterns: ['*.md'],
    canOpen: address => noteAt(address) !== undefined,
    title: address => noteAt(address)?.name ?? '',
  }), 'agent-note: tab type')

  ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab',
    key: ID,
    locale: NS,
    inject: (): NoteTabInjected => ({
      documents,
      library,
      noteAt,
      picturesOf: notePictures,
      locate: noteApi.locate,
      margins: noteApi,
      openPage: () => openPage,
      quickChat,
      hooks: { library },
    }),
  }, NoteTab))
  ctx.slots.inject('sidebar.right.pane.tab.title', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab.title',
    key: ID,
    locale: NS,
    inject: (): NoteTabTitleInjected => ({ noteAt, refresh: library.refresh, hooks: { library } }),
  }, NoteTabTitle))

  // A dsh without the main layout still gets the tab.
  ctx.inject(['layout'], (ctx) => {
    const selection = new SelectionStore()
    const t = ctx.locale.bind(NS)

    ctx.slots.inject('main', () => ctx.slots.register({
      name: 'main',
      key: PANEL,
      locale: NS,
      inject: (): NotesPageInjected => ({
        documents,
        picturesOf: notePictures,
        library,
        select: selection.select,
        margins: noteApi,
        quickChat,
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
        selection.select({ view: viewFor(path, selection.getSnapshot().view, library.getSnapshot().list), path, isAsked: true, step: 'note' })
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
