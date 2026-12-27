/** Browser half: a box to write to an agent in, over the whole window and over whatever other plugins put one over. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-resources/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import { addStyles } from '../../md-editor/src/shared-with-plugins/client/styles.ts'
import css from './client/style.css'
import { registerConversation, registerFrame } from './client/chat-box/register.ts'
import { faceOf } from './client/face.tsx'
import { Guests } from './client/guests.ts'
import { en, zh, type QuickChatKey } from './client/locales.ts'
import { CONVERSATIONS, startTalk } from './client/sending/start.ts'
import { unlessBuiltIn } from './client/older-notes.ts'
import { registerSentPieces, registerWindowBox } from './client/window-box/register.ts'

/** For plugins that are built on this one. What belongs to this dsh, they get as `ctx.quickChat`, and one that is there without the box as well takes only types from here. */
export { Over } from './client/chat-box/over.ts'
export { isWithoutTools } from './client/sending/conversations.ts'
export type { BoxProps, QuickChat } from './client/face.tsx'
export type { Guest } from './client/guests.ts'
export type { Reading } from './client/chat-box/last-words.ts'
export type { Source, Talk } from './client/sending/conversations.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    quickChat: QuickChatKey
  }
}

const ID = 'dsh-plugin-quick-chat'
const NS = 'quickChat'

export const inject = ['slots', 'locale', 'resources']

export function apply(ctx: Context): void {
  ctx.effect(() => addStyles(ID, css), 'quick-chat: styles')
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'quick-chat: copy')
  unlessBuiltIn(ctx, (ctx) => {
    const guests = new Guests()
    registerSentPieces(ctx, guests)
    registerFrame(ctx)
    ctx.inject(CONVERSATIONS, (ctx) => {
      const talk = startTalk(ctx)
      registerConversation(ctx, talk, guests.reading)
      registerWindowBox(ctx, talk, guests)
      ctx.provide('quickChat', faceOf(talk, guests, ctx.locale.bind(NS)))
    })
  })
}
