/** Browser half: comments on the Markdown files of a workspace, beside the editor that shows them, and what conversations show of them. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-resources/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-tool/client'
import { PLACES, addStyles, copy } from 'dsh-plugin-md-editor/client'
import css from './client/style.css'
import { TOOL } from './shared-with-plugins/both/tool.ts'
import { commentsApi } from './client/api.ts'
import { CallRow } from './client/in-conversations/CallRow.tsx'
import { CommentedFiles } from './client/beside-file/commented.ts'
import { CommentsButton, type ButtonInjected } from './client/beside-file/CommentsButton.tsx'
import { CommentsSide, type SideInjected } from './client/beside-file/CommentsSide.tsx'
import { Conversations, type Models, type Services } from './client/sending/conversation.ts'
import { sendFailure } from './client/sending/failure.ts'
import { faceOf } from './client/face.ts'
import { DRAFT, Fields, fieldOf } from './shared-with-plugins/client/fields.ts'
import { en, zh, type PageKey } from './client/locales.ts'
import { SentComments } from './client/in-conversations/SentComments.tsx'
import { sentComments } from './client/in-conversations/user-text.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    mdComments: PageKey
  }
}

const ID = 'dsh-plugin-md-comments'
const NS = 'mdComments'

// With the editor switched off, the Host half stops as well, and there is no text to comment on.
export const inject = ['mdEditor', 'slots', 'locale', 'resources', 'sessions', 'workspaces']

export function apply(ctx: Context): void {
  const begun = new Fields('md-comments.begun')
  const files = new CommentedFiles({
    api: commentsApi,
    sourceOf: address => ctx.resources.source(address),
    isWriting: address => begun.has(fieldOf(address, DRAFT)),
  })
  const conversations = new Conversations(ctx as unknown as Services)

  ctx.effect(() => addStyles(ID, css), 'md-comments: styles')
  // Failures of the editor are put into its own words.
  ctx.effect(() => ctx.locale.register(NS, { zh: { ...copy.zh, ...zh }, en: { ...copy.en, ...en } }), 'md-comments: copy')
  // Each plugin is updated by itself, so this can be an older editor. To wait for places it does not have would look as if all is well.
  if ((PLACES as typeof PLACES | undefined) === undefined) throw new Error(ctx.locale.bind(NS)('editor.old'))
  // Other plugins wait for this by its name, and do without where this plugin is not installed.
  ctx.provide('mdComments', faceOf(files, sendFailure, ctx.locale.bind(NS)))

  ctx.slots.inject('md-editor.file.side', () => ctx.slots.register({
    name: 'md-editor.file.side',
    id: ID,
    locale: NS,
    inject: (): SideInjected => ({ files, begun, conversations }),
  }, CommentsSide))
  ctx.slots.inject('md-editor.file.action', () => ctx.slots.register({
    name: 'md-editor.file.action',
    id: ID,
    locale: NS,
    inject: (): ButtonInjected => ({ files }),
  }, CommentsButton))

  // What dsh makes to choose models with is made for a conversation, and that needs the rest of these.
  ctx.inject(['modelDirectories', 'remote', 'remote.session', 'remote.models', 'remote.subagents'] as never, (ctx) => {
    ctx.effect(() => {
      conversations.models = (ctx as unknown as { readonly modelDirectories: Models }).modelDirectories
      return () => { conversations.models = undefined }
    }, 'md-comments: models')
  })

  ctx.inject(['uiConversation'], (ctx) => {
    ctx.effect(() => ctx.uiConversation.userText.register(sentComments), 'md-comments: sent comments')
    ctx.slots.inject('conversation.user.text.node', () => ctx.slots.register({ name: 'conversation.user.text.node', key: 'mdComments', locale: NS }, SentComments))
  })
  ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({ name: 'tool.call.toolview', key: TOOL, locale: NS }, CallRow))
}
