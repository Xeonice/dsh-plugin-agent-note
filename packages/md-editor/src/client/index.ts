/**
 * Browser half: opens Markdown files of the workspace in the right sidebar to be edited there. Other plugins build on
 * the same editor by importing what is exported here; dsh loads this plugin before them.
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-documentpreview/client'
import css from './style.css'
import { EXTENSIONS } from '../shared.ts'
import { OpenDocuments } from './document.ts'
import { FileStatus, FileView, type FileInjected } from './FileView.tsx'
export type { OpenFileOwner } from './FileView.tsx'
import { fileIo } from './files.ts'
import { en, zh, type EditorKey } from './locales.ts'
import { addStyles, saveOnLeave } from './page.ts'

export { ApiError, HostApi } from './api.ts'
export { ConflictError, OpenDocuments, type DocumentIo, type OpenDocument } from './document.ts'
export { DocumentView, Message, SaveStatus, useDocument } from './DocumentView.tsx'
export { Glyph } from './editor/BlockIcon.tsx'
export type { TextChange } from './editor/changes.ts'
export type { PlacedComment } from './editor/comments.ts'
export type { Anchor } from './editor/passages.ts'
export { pastedPictures, type Pictures } from './editor/pictures.ts'
export { Remarks, type RemarksState, type SelectionAction } from './editor/remarks.ts'
export { failureText, reasonText } from './failure.ts'
export type { EditorKey } from './locales.ts'
export { addStyles, saveOnLeave } from './page.ts'
/** Copy of the editor, for the copy of a plugin that shows it. */
export const copy = { zh, en }

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    mdEditor: EditorKey
  }
}

const ID = 'dsh-plugin-md-editor'
const NS = 'mdEditor'

export const inject = ['slots', 'locale']

export function apply(ctx: Context): void {
  // As in the Host half: what is built on the editor names this in its `inject`, and goes when the editor does.
  ctx.provide('mdEditor', true)
  ctx.effect(() => addStyles(ID, css), 'md-editor: styles')
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'md-editor: copy')

  // Other plugins can use the editor also where dsh shows no files.
  ctx.inject(['documentPreviews', 'resources'], (ctx) => {
    const documents = new OpenDocuments(fileIo)
    const t = ctx.locale.bind(NS)
    const injected = (): FileInjected => ({ documents })

    ctx.effect(() => saveOnLeave(documents), 'md-editor: save on leave')
    // Ahead of dsh's own preview, which stays among the ways to open the file.
    ctx.effect(() => ctx.documentPreviews.register({ id: ID, extensions: EXTENSIONS, title: () => t('viewer'), loading: 'renderer' }), 'md-editor: file type')
    ctx.slots.inject('sidebar.right.tab.document', () => ctx.slots.register({ name: 'sidebar.right.tab.document', key: ID, locale: NS, inject: injected, children: { 'md-editor.file.side': { kind: 'list', scope: 'session' } } }, FileView))
    ctx.slots.inject('sidebar.right.tab.document.action', () => ctx.slots.register({ name: 'sidebar.right.tab.document.action', key: ID, locale: NS, inject: injected, children: { 'md-editor.file.action': { kind: 'list', scope: 'session' } } }, FileStatus))
  })
}
