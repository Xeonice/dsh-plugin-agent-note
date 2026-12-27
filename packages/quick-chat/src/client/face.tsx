/** What this plugin lets others do with the box: have one over something of their own, send without one, and tell it about themselves. This is `ctx.quickChat`. */
import type { ComponentType } from 'react'
import type { PropsRenderFactories } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { Pack, Target } from '../shared-with-plugins/client/outgoing.ts'
import { ChatBox, type ChatBoxProps } from './chat-box/ChatBox.tsx'
import type { Guest, Guests } from './guests.ts'
import type { Translate } from './locales.ts'
import type { Talk } from './sending/conversations.ts'
import { deliver } from './sending/deliver.ts'
import { openFailure } from './sending/failure.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Only there while the plugin with the box is, and dsh has conversations. `ctx.inject(['quickChat'], …)` waits for it. */
    quickChat: QuickChat
  }
}

/** The box as another plugin draws it. How it speaks, and which conversations there are, it knows by itself. */
export type BoxProps = Omit<ChatBoxProps, 'talk' | 'conversation' | 't'> & PropsRenderFactories

export interface QuickChat {
  /** Sends messages, and knows the conversations. There is one for all boxes, as the browser keeps what it knows only once. */
  readonly talk: Talk
  readonly Box: ComponentType<BoxProps>
  /** Send a message without a box. How that goes is in `talk.sends`, and it never throws. */
  readonly deliver: (id: string, to: Target, pack: Pack) => Promise<void>
  /** What the user is told when a conversation cannot be opened, in their language. */
  readonly openFailure: (cause: unknown) => string
  /** Tell the box about what is yours. @returns what takes it back. */
  readonly join: (guest: Guest) => () => void
}

/** @param t - says it in the language of the moment. */
export function faceOf(talk: Talk, guests: Guests, t: Translate): QuickChat {
  return {
    talk,
    Box: ({ renderFactorySlot, ...props }) => <ChatBox {...props} talk={talk} conversation={over => renderFactorySlot('quick-chat.chat', over)} t={t} />,
    deliver: (id, to, pack) => deliver(talk, id, to, pack, t),
    openFailure: cause => openFailure(cause, t),
    join: guest => guests.join(guest),
  }
}
