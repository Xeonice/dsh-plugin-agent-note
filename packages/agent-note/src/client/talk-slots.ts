/** Puts what notes have to do with conversations into dsh's own pages. */
import type { Context } from '@deepseek-ai/cordis'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-chat/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type {} from '@deepseek-ai/dsh-client-ui-tool/client'
import type {} from 'dsh-plugin-quick-chat/client'
import { isTrashPath, noteNameOf } from '../both/contract.ts'
import type { NoteApi } from './api.ts'
import type { Library } from './library.ts'
import { NOTE_TOOLS } from './in-conversations/note-call.ts'
import { readingFrom } from './in-conversations/reading.ts'
import { NoteName, type NoteNameInjected } from './in-conversations/NoteName.tsx'
import { SaveAnswer, SavedAnswers, type SaveAnswerInjected } from './in-conversations/SaveAnswer.tsx'
import { SentComments, type SentCommentsInjected } from './in-conversations/SentComments.tsx'
import { NoteCard, type NoteCardInjected } from './in-conversations/ToolCards.tsx'
import { noteDeeds } from './in-conversations/turn-notes.ts'
import { TurnNotes, type TurnNotesInjected } from './in-conversations/TurnNotes.tsx'
import { noteNames, sentComments } from './in-conversations/user-text.ts'
import { isNotePath } from './note-to-agent/message.ts'
import { PANEL } from './notes-page/panel.ts'

const NS = 'agentNote'

/** Whether the file at this path is shown as a note, also one of an agent's, or one in the trash. */
const isNote = (path: string): boolean => {
  const slashed = path.replaceAll('\\', '/')
  return isNotePath(path) || noteNameOf(slashed) !== undefined || isTrashPath(slashed)
}

export interface TalkOptions {
  readonly api: Pick<NoteApi, 'list' | 'changeMargin'>
  /** Show a note in the notes page; undefined where dsh has no room for one. */
  readonly openNote: () => ((path: string) => void) | undefined
  /** The notes as far as this page knows them. */
  readonly library: Library
}

export function registerTalk(ctx: Context, { api, openNote, library }: TalkOptions): void {
  const titleOf = (path: string): string | undefined => library.getSnapshot().list?.notes.find(row => row.path === path)?.title

  ctx.effect(() => ctx.quickChat.join({ page: PANEL, reading: readingFrom(library, ctx.locale.bind(NS)), saysHeadings: isNotePath, writesItself: isNote }), 'agent-note: what the box is told')

  ctx.inject(['uiConversation', 'sessions'], (ctx) => {
    ctx.effect(() => ctx.uiConversation.userText.register(sentComments), 'agent-note: sent comments')
    ctx.slots.inject('conversation.user.text.node', () => ctx.slots.register({
      name: 'conversation.user.text.node',
      key: 'agentNote',
      locale: NS,
      inject: (): SentCommentsInjected => ({ refresh: library.refresh, hooks: { library } }),
    }, SentComments))
    ctx.effect(() => ctx.uiConversation.userText.register(noteNames), 'agent-note: names of notes')
    ctx.slots.inject('conversation.user.text.node', () => ctx.slots.register({
      name: 'conversation.user.text.node',
      key: 'agentNoteName',
      locale: NS,
      inject: (): NoteNameInjected => ({ refresh: library.refresh, openNote, hooks: { library } }),
    }, NoteName))

    // The Host half of dsh has something else by this name, and its type is the one that `Context` has here.
    const { sessions } = ctx as unknown as { readonly sessions: ISessions }
    ctx.effect(() => ctx.uiConversation.events.register(noteDeeds), 'agent-note: notes of a turn')
    ctx.slots.inject('conversation.chat.turnTail', () => ctx.slots.register({
      name: 'conversation.chat.turnTail',
      id: 'agent-note.notes',
      locale: NS,
      inject: (sessionId: SessionId): TurnNotesInjected => {
        const binding = sessions.binding(sessionId)
        if (binding === undefined) throw new Error(`agent-note: no session "${sessionId}"`)
        const chat = ctx.uiConversation.binding(binding).target('chat')
        return { openNote, refresh: library.refresh, hooks: { library }, keyedHooks: { deeds: turn => chat.getSnapshot()!.nodes.turnDataSource(Number(turn), 'agent-note-deed') } }
      },
    }, TurnNotes))
    const answers = new SavedAnswers(api)
    ctx.slots.inject('conversation.chat.assistant-actions', () => ctx.slots.register({
      name: 'conversation.chat.assistant-actions',
      id: 'agent-note.save',
      // Behind dsh's own.
      order: 30,
      locale: NS,
      inject: (sessionId: SessionId): SaveAnswerInjected => ({
        answers,
        openNote,
        answerOf: (messageId) => {
          const binding = sessions.binding(sessionId)
          const chat = binding && ctx.uiConversation.binding(binding).snapshot.getSnapshot().views.get('chat')
          const texts: string[] = []
          for (const node of chat?.legacy.nodes ?? []) {
            if (node.kind === 'assistant' && node.messageId === messageId) for (const block of node.blocks) if (block.kind === 'text') texts.push(block.text)
          }
          const text = texts.join('\n\n').trim()
          const title = sessions.list.getSnapshot().byId[sessionId]?.displayTitle ?? ''
          return text === '' ? undefined : { id: messageId, text, source: { session: sessionId, title } }
        },
      }),
    }, SaveAnswer))
  })

  ctx.slots.inject('tool.call.toolview', function* () {
    // What a diff says is dsh's own copy.
    const say = ctx.locale.bind('conversation')
    const injected: NoteCardInjected = {
      titleOf,
      openNote,
      diffLabels: () => ({
        codeLabel: say('codeBlock.title'), wrapLabel: say('codeBlock.wrap'), unwrapLabel: say('codeBlock.unwrap'),
        copy: say('copy'), copied: say('copied'), collapse: say('collapse'), collapseAria: say('diff.collapseAria'),
        expand: count => say('diff.expandRest', { count }), expandAria: count => say('diff.expandAria', { count }),
      }),
    }
    for (const key of NOTE_TOOLS) yield ctx.slots.register({ name: 'tool.call.toolview', key, locale: NS, inject: () => injected }, NoteCard)
  })
}
