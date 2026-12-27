/** Copy of this plugin: what the box says wherever it is, and what the one over the window says besides. */
import { enChat, zhChat } from './chat-box/words.ts'
import { enWindow, zhWindow } from './window-box/words.ts'

export const zh = { ...zhChat, ...zhWindow }

export type QuickChatKey = keyof typeof zh
export type Translate = (key: QuickChatKey, params?: Record<string, string | number>) => string

export const en: Record<QuickChatKey, string> = { ...enChat, ...enWindow }
