/** Puts what notes have to do with conversations into dsh's own pages. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-chat/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type {} from '@deepseek-ai/dsh-client-ui-tool/client'
import { Conversation, HeldConversation, type ConversationInjected, type HeldInjected } from '../../../quick-chat/src/client/chat-box/Conversation.tsx'
import { FieldFrame } from '../../../quick-chat/src/client/chat-box/FieldFrame.tsx'
import { canBeWithout } from '../../../quick-chat/src/client/chat-box/dsh-field.ts'
import type { NoteApi } from './api.ts'
import type { Library } from './library.ts'
import { NOTE_TOOLS } from './in-conversations/note-call.ts'
import { readingFrom } from './in-conversations/reading.ts'
import { NoteName, type NoteNameInjected } from './in-conversations/NoteName.tsx'
import { SaveAnswer, SavedAnswers, type SaveAnswerInjected } from './in-conversations/SaveAnswer.tsx'
import { SentComments, type SentCommentsInjected } from './in-conversations/SentComments.tsx'
import { Talk, TalkSource, type Models, type Services, type Unread } from '../../../quick-chat/src/client/sending/conversations.ts'
import { NoteCard, type NoteCardInjected } from './in-conversations/ToolCards.tsx'
import { noteDeeds } from './in-conversations/turn-notes.ts'
import { TurnNotes, type TurnNotesInjected } from './in-conversations/TurnNotes.tsx'
import { noteNames, sentComments } from './in-conversations/user-text.ts'

const NS = 'agentNote'

export interface TalkOptions {
  readonly api: Pick<NoteApi, 'list' | 'changeMargin'>
  /** Show a note in the notes page; undefined where dsh has no room for one. */
  readonly openNote: () => ((path: string) => void) | undefined
  /** The notes as far as this page knows them. */
  readonly library: Library
}

/**
 * @returns what sends messages and shows conversations, while this dsh has any. One without them still has notes, and
 *   comments that agents find by themselves.
 */
export function registerTalk(ctx: Context, { api, openNote, library }: TalkOptions): TalkSource {
  const source = new TalkSource()
  const titleOf = (path: string): string | undefined => library.getSnapshot().list?.notes.find(row => row.path === path)?.title

  ctx.inject(['sessions', 'workspaces', 'uiWorkspace', 'uiSession', 'conversation'], (ctx) => {
    const talk = new Talk(ctx as unknown as Services)
    ctx.effect(() => {
      source.set(talk)
      return () => { source.set(undefined) }
    }, 'agent-note: conversations')
    // What it makes for a conversation is dsh's own as well, and that needs the rest of these.
    ctx.inject(['modelDirectories', 'remote', 'remote.session', 'remote.models', 'remote.subagents'] as never, (ctx) => {
      ctx.effect(() => {
        talk.models = (ctx as unknown as { readonly modelDirectories: Models }).modelDirectories
        return () => { talk.models = undefined }
      }, 'agent-note: models')
    })
    ctx.inject(['uiSession.sessionStatus'] as never, (ctx) => {
      ctx.effect(() => {
        talk.unread = (ctx as unknown as { readonly uiSession: { readonly sessionStatus: Unread } }).uiSession.sessionStatus
        return () => { talk.unread = undefined }
      }, 'agent-note: unread conversations')
    })
    ctx.effect(() => ctx.slots.registerFactory({
      name: 'agent-note.chat',
      scope: 'root',
      locale: NS,
      inject: (): HeldInjected => ({ talk }),
      children: { 'agent-note.conversation': { kind: 'single', scope: 'session' } },
    }, HeldConversation), 'agent-note: conversation over a note')
    // How a turn went wrong is dsh's own copy.
    const say = ctx.locale.bind('chat')
    const reading = readingFrom(library, ctx.locale.bind(NS))
    const reasons: Partial<Record<string, () => string>> = {
      AUTH: () => say('message.failure.auth'), QUOTA: () => say('message.failure.quota'), ACCOUNT_QUOTA: () => say('message.failure.quota'),
      ACCOUNT_SIGNED_OUT: () => say('message.failure.accountSignedOut'), ACCOUNT_SIGN_IN_REQUIRED: () => say('message.failure.accountSignInRequired'),
      INTERRUPTED: () => say('message.failure.interrupted'),
    }
    ctx.slots.inject('agent-note.conversation', () => ctx.slots.register({
      name: 'agent-note.conversation',
      locale: NS,
      inject: (): ConversationInjected => ({ reasonOf: code => reasons[code]?.(), hooks: { reading } }),
    }, Conversation))
  })
  ctx.slots.inject('conversation.hero.frame', function* () {
    yield ctx.slots.register({ name: 'conversation.hero.frame', id: 'agent-note.box' }, FieldFrame)
    yield canBeWithout.begin()
  })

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

    const { sessions } = ctx as unknown as Services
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

  return source
}
