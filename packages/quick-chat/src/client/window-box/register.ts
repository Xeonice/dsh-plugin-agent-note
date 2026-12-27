/** Puts the box over the whole window into dsh, with all that leads to it. Whatever this dsh does not have, the box does without. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import { Fields } from '../../../../md-comments/src/shared-with-plugins/client/fields.ts'
import { inFront } from '../looking-at/in-front.ts'
import { mark, unmark } from '../looking-at/mark.ts'
import type { Piece, Selected } from '../looking-at/piece.ts'
import { SelectedStore } from '../looking-at/selected.ts'
import { show } from '../looking-at/show.ts'
import { onScreen } from '../looking-at/viewers/viewer.ts'
import type { Kept } from '../../shared-with-plugins/client/kept.ts'
import { LOWER_RIGHT, PlaceStore } from '../../shared-with-plugins/client/place.ts'
import { callerOf } from '../chat-box/standing.ts'
import type { Services, Talk, TalkSource } from '../sending/conversations.ts'
import { AroundStore } from './around.ts'
import { AskInConversation, AskInEditor, type AskInConversationInjected, type AskInEditorInjected } from './AskElsewhere.tsx'
import { BegunPictures } from './begun-pictures.ts'
import { CommentsInBox } from './comments.ts'
import { GatheredStore, idOf, type Thing } from './gathered.ts'
import { ownNow } from './own.ts'
import { PresenceStore } from './presence.ts'
import { Rest } from './rest.ts'
import { WINDOW } from './subject.ts'
import { SentPiece } from './SentPiece.tsx'
import { sentPieces } from './sent-pieces.ts'
import { WindowBox, type WindowBoxInjected } from './WindowBox.tsx'

const NS = 'agentNote'

/** @param talk - what sends messages, once this dsh has that. */
export function registerWindowBox(ctx: Context, talk: TalkSource): void {
  ctx.inject(['uiConversation'], (ctx) => {
    ctx.effect(() => ctx.uiConversation.userText.register(sentPieces), 'agent-note: sent pieces')
    ctx.slots.inject('conversation.user.text.node', () => ctx.slots.register({ name: 'conversation.user.text.node', key: 'agentNotePiece' }, SentPiece))
  })
  // The same that this takes. Without it, there is nobody to ask.
  ctx.inject(['sessions', 'workspaces', 'uiWorkspace', 'uiSession', 'conversation'], (ctx) => {
    const { sessions } = ctx as unknown as Services
    const files = { resources: ctx.resources, sessions }
    const kept: Kept = { typed: new Fields('agent-notes.window.begun'), pictures: new BegunPictures() }
    const field: WindowBoxInjected['field'] = { current: null }
    const place = new PlaceStore('agent-notes.window.box', LOWER_RIGHT)
    const [gathered, comments, presence, around, selected] = [new GatheredStore(), new CommentsInBox(), new PresenceStore(), new AroundStore(), new SelectedStore(files)]
    let sidebar: Context['sidebarRight'] | undefined
    const rest = new Rest(() => sidebar?.isFullscreen() === true)

    const inFrontNow = () => sidebar && inFront({ sidebarRight: sidebar, ...files })
    const begun = () => ({ hasMore: kept.pictures.of(WINDOW).length > 0, hasText: kept.typed.get(WINDOW) !== undefined })
    /** @returns the conversation the box opens with. Undefined for a new one. */
    const turn = (talk: Talk): string | undefined => {
      const target = talk.chosen.targetOf(WINDOW, undefined)
      const chosen = target !== undefined && 'session' in target ? target.session : undefined
      const caller = callerOf(talk, WINDOW, around.getSnapshot().session, chosen)
      if (caller === undefined || caller === chosen) return chosen
      talk.chosen.choose(WINDOW, undefined, { session: caller })
      return caller
    }
    const open = (): void => {
      const now = talk.getSnapshot()
      const session = now && turn(now)
      presence.open()
      const { hasMore, hasText } = begun()
      // Comments that are in the box by now are what the user is looking at.
      gathered.open(inFrontNow(), { session, hasMore: hasMore || comments.getSnapshot() !== undefined, hasText })
    }
    const marked = new Set<string>()
    const markIt = (id: string, ranges: readonly Range[]): void => {
      marked.add(id)
      mark(id, ranges)
    }
    const ask = (about: Selected): void => {
      markIt(gathered.add({ kind: 'piece', piece: about.piece }), about.ranges)
      presence.open(about)
    }
    /** The browser still has the selection when somebody else's button is pressed. */
    const askHere = (piece: Piece): void => {
      const selection = getSelection()
      ask({ piece, ...onScreen(selection === null || selection.rangeCount === 0 ? [] : [selection.getRangeAt(0).cloneRange()]) })
    }
    const showThing = (thing: Thing): void => {
      const piece = thing.kind === 'piece' ? thing.piece : thing.kind === 'file' ? { origin: thing } : undefined
      if (piece === undefined || sidebar === undefined) return
      show(piece, { sidebarRight: sidebar }, () => ownNow()?.getBoundingClientRect(), (range) => {
        // It has no colour since the page was loaded again.
        if (thing.kind === 'piece' && !marked.has(idOf(thing)) && gathered.getSnapshot().things.includes(thing)) markIt(idOf(thing), [range])
      })
    }

    ctx.effect(() => selected.watch(), 'agent-note: what is selected')
    ctx.effect(() => {
      const look = (): void => {
        const { isOpen } = presence.getSnapshot()
        comments.open(isOpen)
        if (!isOpen) gathered.close(begun())
      }
      // The box may have been open when the page was loaded again.
      look()
      return presence.subscribe(look)
    }, 'agent-note: what comes and goes with the box')
    ctx.effect(() => {
      const keep = (): void => {
        const ids = new Set(gathered.getSnapshot().things.map(idOf))
        for (const id of marked) if (!ids.has(id) && marked.delete(id)) unmark(id)
      }
      const stop = gathered.subscribe(keep)
      return () => {
        stop()
        for (const id of marked) unmark(id)
      }
    }, 'agent-note: marks')
    ctx.inject(['layout'], (ctx) => {
      const look = (): void => { around.put({ panel: ctx.layout.panelInfo.getSnapshot().activePanelId }) }
      ctx.effect(() => {
        look()
        return ctx.layout.panelInfo.subscribe(look)
      }, 'agent-note: page')
    })
    ctx.inject(['sidebarRight'], (ctx) => {
      const look = (): void => { around.put({ session: ctx.sidebarRight.mounted.getSnapshot() }) }
      ctx.effect(() => {
        sidebar = ctx.sidebarRight
        look()
        const stop = ctx.sidebarRight.mounted.subscribe(look)
        return () => {
          stop()
          sidebar = undefined
          around.put({ session: undefined })
        }
      }, 'agent-note: right sidebar')
    })
    // Of a plugin that need not be there.
    ctx.inject(['mdComments'], (ctx) => {
      ctx.effect(() => {
        comments.use(ctx.mdComments)
        return () => { comments.use(undefined) }
      }, 'agent-note: comments on files')
    })

    ctx.slots.inject('shell.overlay', () => ctx.slots.register({
      name: 'shell.overlay',
      id: 'agent-note.window',
      locale: NS,
      inject: (): WindowBoxInjected => ({
        kept, place, gathered, comments, presence, rest, field,
        inFront: inFrontNow, show: showThing, onOpen: open,
        onAsk: (about) => {
          ask(about)
          selected.clear()
        },
        hooks: { talk, selected, around },
      }),
    }, WindowBox))
    const onShown: AskInEditorInjected['onShown'] = file => comments.show(file)
    ctx.slots.inject('md-editor.file.side', () => ctx.slots.register({
      name: 'md-editor.file.side',
      id: 'agent-note.window',
      locale: NS,
      inject: (): AskInEditorInjected => ({ ask: askHere, onShown }),
    }, AskInEditor))
    ctx.slots.inject('conversation.chat.selection-actions', () => ctx.slots.register({
      name: 'conversation.chat.selection-actions',
      id: 'agent-note.window',
      locale: NS,
      inject: (): AskInConversationInjected => ({ ask: askHere, titleOf: session => sessions.list.getSnapshot().byId[session]?.displayTitle ?? '' }),
    }, AskInConversation))
  })
}
