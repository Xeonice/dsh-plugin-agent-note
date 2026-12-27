/** Gets hold of the conversations of this dsh. */
import type { Context } from '@deepseek-ai/cordis'
import { Talk, type Models, type Services, type Unread, type Uploads } from './conversations.ts'

/** What `startTalk` needs of dsh. A dsh without conversations has none of these. */
export const CONVERSATIONS = ['sessions', 'workspaces', 'uiWorkspace', 'uiSession', 'conversation']

export function startTalk(ctx: Context): Talk {
  const talk = new Talk(ctx as unknown as Services)
  // What dsh has to choose models with is made for a conversation, and that needs the rest of these.
  ctx.inject(['modelDirectories', 'remote', 'remote.session', 'remote.models', 'remote.subagents'] as never, (ctx) => {
    ctx.effect(() => {
      talk.models = (ctx as unknown as { readonly modelDirectories: Models }).modelDirectories
      return () => { talk.models = undefined }
    }, 'quick-chat: models')
  })
  ctx.inject(['uiSession.sessionStatus'] as never, (ctx) => {
    ctx.effect(() => {
      talk.unread = (ctx as unknown as { readonly uiSession: { readonly sessionStatus: Unread } }).uiSession.sessionStatus
      return () => { talk.unread = undefined }
    }, 'quick-chat: unread conversations')
  })
  ctx.inject(['inputTriggers'] as never, (ctx) => {
    ctx.effect(() => {
      talk.triggers = (ctx as unknown as { readonly inputTriggers: NonNullable<Talk['triggers']> }).inputTriggers
      return () => { talk.triggers = undefined }
    }, 'quick-chat: files and commands in the message field')
  })
  ctx.inject(['fileUpload'] as never, (ctx) => {
    ctx.effect(() => {
      talk.uploads = (ctx as unknown as { readonly fileUpload: Uploads }).fileUpload
      return () => { talk.uploads = undefined }
    }, 'quick-chat: files from the computer')
  })
  return talk
}
