/** Puts the conversation in the box into dsh, which hands conversations down to its slots only. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-chat/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { Source, Talk } from '../sending/conversations.ts'
import { Conversation, HeldConversation, type ConversationInjected, type HeldInjected } from './Conversation.tsx'
import { canBeWithout } from './dsh-field.ts'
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

/** Lets the box take dsh's own message field out of a conversation. */
export function registerFrame(ctx: Context): void {
  ctx.slots.inject('conversation.hero.frame', function* () {
    yield ctx.slots.register({ name: 'conversation.hero.frame', id: 'quick-chat.box' }, FieldFrame)
    yield canBeWithout.begin()
  })
}
