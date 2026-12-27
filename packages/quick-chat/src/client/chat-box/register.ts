/** Puts the conversation in the box into dsh, which hands conversations down to its slots only. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-chat/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { Source, Talk } from '../sending/conversations.ts'
import { Conversation, HeldConversation, type ConversationInjected, type HeldInjected } from './Conversation.tsx'
import { Attachments, Controls } from './Controls.tsx'
import { FieldFrame } from './FieldFrame.tsx'
import type { Reading } from './last-words.ts'

const NS = 'quickChat'

/** @param reading - puts into words what agents say and do. */
export function registerConversation(ctx: Context, talk: Talk, reading: Source<Reading>): void {
  ctx.effect(() => ctx.slots.registerFactory({
    name: 'quick-chat.chat',
    scope: 'root',
    locale: NS,
    inject: (): HeldInjected => ({ talk }),
    children: { 'quick-chat.conversation': { kind: 'single', scope: 'session' } },
  }, HeldConversation), 'quick-chat: conversation in the box')
  // How a turn went wrong is dsh's own copy.
  const say = ctx.locale.bind('chat')
  const reasons: Partial<Record<string, () => string>> = {
    AUTH: () => say('message.failure.auth'), QUOTA: () => say('message.failure.quota'), ACCOUNT_QUOTA: () => say('message.failure.quota'),
    ACCOUNT_SIGNED_OUT: () => say('message.failure.accountSignedOut'), ACCOUNT_SIGN_IN_REQUIRED: () => say('message.failure.accountSignInRequired'),
    INTERRUPTED: () => say('message.failure.interrupted'),
  }
  ctx.slots.inject('quick-chat.conversation', () => ctx.slots.register({
    name: 'quick-chat.conversation',
    locale: NS,
    inject: (): ConversationInjected => ({ reasonOf: code => reasons[code]?.(), hooks: { reading } }),
  }, Conversation))
}

/** Lets the box put its own controls into dsh's message field, and take from that what it has a place of its own for. */
export function registerField(ctx: Context): void {
  ctx.slots.inject('conversation.hero.frame', () => ctx.slots.register({ name: 'conversation.hero.frame', id: 'quick-chat.box' }, FieldFrame))
  ctx.slots.inject('conversation.input.left', () => ctx.slots.register({ name: 'conversation.input.left', id: 'quick-chat.controls' }, Controls))
  ctx.slots.inject('conversation.input.attachments', () => {
    let taken: Drawn | undefined
    let giveBack: (() => void) | undefined
    const look = (): void => {
      // What is drawn there otherwise, whoever it is from.
      const drawn = ctx.slots.entries(ATTACHMENTS).filter(({ component }) => component !== Attachments)
        .toSorted((one, other) => (one.options.priority ?? 0) - (other.options.priority ?? 0))[0]
      if (drawn === taken) return
      giveBack?.()
      ;[taken, giveBack] = [drawn, undefined]
      // With parts of its own, it could not be drawn in another place. The box is less neat then, and nothing else is different.
      if (drawn === undefined || drawn.children !== undefined || drawn.store !== undefined) return
      giveBack = takeOver(ctx, drawn)
    }
    const stop = ctx.slots.subscribe(ATTACHMENTS, look)
    look()
    return () => {
      stop()
      giveBack?.()
    }
  })
}

const ATTACHMENTS = 'conversation.input.attachments'
type Drawn = ReturnType<Context['slots']['entries']>[number]

/** Stand before what is drawn there, and hand that on wherever the field is not in the box. */
function takeOver(ctx: Context, { component, locale, inject, options: { priority = 0 } }: Drawn): () => void {
  const stop = ctx.slots.register({ name: ATTACHMENTS, priority: priority - 1, children: { 'quick-chat.attachments': { kind: 'single', scope: 'session-maybe' } } }, Attachments)
  // It is what dsh has made of a registration that had these very parts.
  ctx.slots.register({ name: 'quick-chat.attachments', ...locale === undefined ? {} : { locale }, ...inject === undefined ? {} : { inject } } as never, component as never)
  return stop
}
