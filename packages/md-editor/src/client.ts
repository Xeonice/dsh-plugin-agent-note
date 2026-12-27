/**
 * Browser half: opens Markdown files of the workspace in the right sidebar to be edited there. Other plugins build on
 * the same editor by importing what is exported here; dsh loads this plugin before them.
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-documentpreview/client'
import css from './client/style.css'
import { EXTENSIONS } from './shared-with-plugins/both/markdown-files.ts'
import { OpenDocuments } from './client/open-file/document.ts'
import { FileStatus, FileView, type FileInjected } from './client/open-file/FileView.tsx'
export type { OpenFileOwner } from './client/open-file/FileView.tsx'
import { fileIo } from './client/open-file/files.ts'
import { en, zh, type EditorKey } from './client/locales.ts'
import { saveOnLeave } from './client/whole-page.ts'
import { addStyles } from './shared-with-plugins/client/styles.ts'

export { ApiError, HostApi } from './client/api.ts'
export { ConflictError, OpenDocuments, type DocumentIo, type OpenDocument } from './client/open-file/document.ts'
export { DocumentView, Message, SaveStatus, useDocument } from './client/open-file/DocumentView.tsx'
export { Glyph } from './shared-with-plugins/client/Glyph.tsx'
export type { TextChange } from './client/comments-and-changes/changes.ts'
export type { PlacedComment } from './client/comments-and-changes/comments.ts'
export type { Anchor } from './shared-with-plugins/both/passages.ts'
export { pastedPictures, type Pictures } from './client/editor/pictures.ts'
export { Remarks, type RemarksState, type SelectionAction } from './client/comments-and-changes/remarks.ts'
export { failureText, reasonText } from './client/failure.ts'
export type { EditorKey } from './client/locales.ts'
export { saveOnLeave } from './client/whole-page.ts'
export { addStyles } from './shared-with-plugins/client/styles.ts'
/** Where other plugins can put something beside a file. One that is built on these can tell by this that it has got an editor from before there were any. */
export const PLACES = ['md-editor.file.side', 'md-editor.file.action'] as const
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

    ctx.effect(() => saveOnLeave(documents, 'md-editor.unsaved'), 'md-editor: save on leave')
    // Ahead of dsh's own preview, which stays among the ways to open the file.
    ctx.effect(() => ctx.documentPreviews.register({ id: ID, extensions: EXTENSIONS, title: () => t('viewer'), loading: 'renderer' }), 'md-editor: file type')
    ctx.slots.inject('sidebar.right.tab.document', () => ctx.slots.register({ name: 'sidebar.right.tab.document', key: ID, locale: NS, inject: injected, children: { 'md-editor.file.side': { kind: 'list', scope: 'session' } } }, FileView))
    ctx.slots.inject('sidebar.right.tab.document.action', () => ctx.slots.register({ name: 'sidebar.right.tab.document.action', key: ID, locale: NS, inject: injected, children: { 'md-editor.file.action': { kind: 'list', scope: 'session' } } }, FileStatus))
  })
}
