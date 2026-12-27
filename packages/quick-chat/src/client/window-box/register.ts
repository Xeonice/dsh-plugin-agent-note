/** Puts the box over the whole window into dsh, with all that leads to it. Whatever this dsh does not have, the box does without. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import { absoluteFileAddress } from '@deepseek-ai/dsh-util-workspace-path'
import { Fields } from '../../../../md-comments/src/shared-with-plugins/client/fields.ts'
import { KEYS } from '../browser-keys.ts'
import { fileOf } from '../looking-at/files.ts'
import { tabInFront, type FrontTab } from '../looking-at/in-front.ts'
import { mark, unmark } from '../looking-at/mark.ts'
import type { Piece, Selected } from '../looking-at/piece.ts'
import { SelectedStore } from '../looking-at/selected.ts'
import { show } from '../looking-at/show.ts'
import { isFloating } from '../looking-at/tabs.ts'
import { onScreen } from '../looking-at/viewers/viewer.ts'
import { FileStore, type Kept } from '../../shared-with-plugins/client/kept.ts'
import { LOWER_RIGHT, PlaceStore } from '../../shared-with-plugins/client/place.ts'
import { callerOf } from '../chat-box/standing.ts'
import type { Guests } from '../guests.ts'
import type { Services, Talk } from '../sending/conversations.ts'
import { AroundStore } from './around.ts'
import { AskInConversation, AskInEditor, type AskInConversationInjected, type AskInEditorInjected } from './AskElsewhere.tsx'
import { BegunPictures } from './begun-pictures.ts'
import { ByItself } from './by-itself.ts'
import { CommentsInBox } from './comments.ts'
import { GatheredStore, idOf, type Opening, type Thing } from './gathered.ts'
import { ownNow } from './own.ts'
import { onPageChange } from './page-changes.ts'
import { PresenceStore } from './presence.ts'
import { Rest } from './rest.ts'
import { WINDOW } from './subject.ts'
import { SentPiece } from './SentPiece.tsx'
import { sentPieces } from './sent-pieces.ts'
import { WindowBox, type WindowBoxInjected } from './WindowBox.tsx'

const NS = 'quickChat'

/** Shows what was sent from the box as such, in every conversation. */
export function registerSentPieces(ctx: Context, guests: Guests): void {
  ctx.inject(['uiConversation'], (ctx) => {
    ctx.effect(() => ctx.uiConversation.userText.register(sentPieces(guests.saysHeadings)), 'quick-chat: sent pieces')
    ctx.slots.inject('conversation.user.text.node', () => ctx.slots.register({ name: 'conversation.user.text.node', key: 'quickChatPiece' }, SentPiece))
  })
}

export function registerWindowBox(ctx: Context, talk: Talk, guests: Guests): void {
  const { sessions } = ctx as unknown as Services
  const files = { resources: ctx.resources, sessions }
  const kept: Kept = { typed: new Fields(KEYS.begun), pictures: new BegunPictures(), files: new FileStore() }
  const field: WindowBoxInjected['field'] = { current: null }
  const place = new PlaceStore(KEYS.place, LOWER_RIGHT)
  const [gathered, comments, presence, around, selected] = [new GatheredStore(), new CommentsInBox(), new PresenceStore(), new AroundStore(), new SelectedStore(files)]
  let sidebar: Context['sidebarRight'] | undefined

  const tabNow = (): FrontTab | undefined => sidebar && tabInFront({ sidebarRight: sidebar, ...files })
  /** What the box can be beside. A note has a way of its own to an agent there. */
  const besideNow = (): FrontTab | undefined => {
    const tab = tabNow()
    return tab?.thing?.kind === 'file' && guests.writesItself(tab.thing.path) ? undefined : tab
  }
  const rest = new Rest({
    isCovered: () => sidebar?.isFullscreen() === true,
    beside: () => {
      const body = besideNow()?.body
      return body === undefined || isFloating(body) ? undefined : body
    },
    place,
  })
  const begun = () => ({ hasMore: kept.pictures.of(WINDOW).length + kept.files.of(WINDOW).length > 0, hasText: kept.typed.get(WINDOW) !== undefined })
  const chosenNow = (): string | undefined => {
    const target = talk.chosen.targetOf(WINDOW, undefined)
    return target !== undefined && 'session' in target ? target.session : undefined
  }
  /** @returns the conversation the box opens with. Undefined for a new one. */
  const turn = (): string | undefined => {
    const chosen = chosenNow()
    const caller = callerOf(talk, WINDOW, around.getSnapshot().session, chosen)
    if (caller === undefined || caller === chosen) return chosen
    talk.chosen.choose(WINDOW, undefined, { session: caller })
    return caller
  }
  /** Comments that are in the box by now are what the user is looking at. */
  const openingNow = (session = chosenNow()): Opening => {
    const { hasMore, hasText } = begun()
    return { session, hasMore: hasMore || comments.getSnapshot() !== undefined, hasText }
  }
  /** Whether the user has written something in it, or put something into it. */
  const hasBegun = (): boolean => {
    const { hasMore, hasText } = begun()
    const { things, own } = gathered.getSnapshot()
    return hasMore || hasText || things.some(thing => idOf(thing) !== own)
  }
  const isInUse = (): boolean =>
    hasBegun() || talk.sends.of(WINDOW) !== undefined || talk.followed.of(WINDOW) !== undefined || ownNow()?.contains(document.activeElement) === true
  // What they have begun goes where they wanted it to. Only when they come back to the box themselves, it turns to who waits for them.
  const byItself = new ByItself({ presence, gathered, tabNow: besideNow, turn: () => hasBegun() ? chosenNow() : turn(), begun: openingNow, isInUse })
  const open = (): void => {
    byItself.welcome()
    const session = turn()
    presence.open()
    gathered.open(tabNow()?.thing, openingNow(session))
  }
  const fileAt = (path: string): Thing => {
    const { session } = around.getSnapshot()
    return (session === undefined ? undefined : fileOf(session, path, files)) ?? { kind: 'file', path, address: absoluteFileAddress(path) }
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

  ctx.effect(() => selected.watch(), 'quick-chat: what is selected')
  ctx.effect(() => {
    const look = (): void => {
      const { session } = around.getSnapshot()
      if (session !== undefined) talk.shown(session)
    }
    look()
    return around.subscribe(look)
  }, 'quick-chat: empty conversations')
  ctx.effect(() => {
    /** The tab beside which the user has turned to it. */
    let turnedAt: string | undefined
    const look = (): void => {
      const { isOpen, isByItself } = presence.getSnapshot()
      const tab = besideNow()
      const at = tab?.id
      if (!isOpen) turnedAt = undefined
      // What is in it stays when the user looks at something that is no file.
      else if (at !== undefined && isInUse()) turnedAt = at
      // Until the user turns to a box that is only there, the comments can still be sent from where they are.
      const isTurnedTo = turnedAt !== undefined && (at === undefined || turnedAt === at)
      comments.open(isOpen && (!isByItself || isTurnedTo), tab?.thing?.kind === 'file' ? tab.thing.path : undefined)
      if (!isOpen) gathered.close(begun())
    }
    // The box may have been open when the page was loaded again.
    look()
    // Comments that go with the last tab would keep the box from going with the next one.
    const lookAll = (): void => {
      look()
      byItself.look()
    }
    // The focus is nowhere while it goes from one to the other.
    const lookSoon = (): void => { setTimeout(lookAll) }
    const stops = [presence.subscribe(look), onPageChange(lookAll), ...[talk.sends, talk.followed, kept.pictures, kept.files, gathered, around].map(source => source.subscribe(lookSoon))]
    for (const type of ['focusin', 'focusout'] as const) document.addEventListener(type, lookSoon)
    return () => {
      for (const stop of stops) stop()
      for (const type of ['focusin', 'focusout'] as const) document.removeEventListener(type, lookSoon)
    }
  }, 'quick-chat: what comes and goes with the box')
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
  }, 'quick-chat: marks')
  ctx.inject(['layout'], (ctx) => {
    const look = (): void => { around.put({ panel: ctx.layout.panelInfo.getSnapshot().activePanelId }) }
    ctx.effect(() => {
      look()
      return ctx.layout.panelInfo.subscribe(look)
    }, 'quick-chat: page')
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
    }, 'quick-chat: right sidebar')
  })
  // Of a plugin that need not be there.
  ctx.inject(['mdComments'], (ctx) => {
    ctx.effect(() => {
      comments.use(ctx.mdComments)
      return () => { comments.use(undefined) }
    }, 'quick-chat: comments on files')
  })

  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: 'quick-chat.window',
    locale: NS,
    inject: (): WindowBoxInjected => ({
      talk, kept, place, gathered, comments, presence, rest, field,
      inFront: () => tabNow()?.thing, show: showThing, onOpen: open, fileAt, onPutAway: () => { byItself.putAway() },
      onAsk: (about) => {
        ask(about)
        selected.clear()
      },
      hooks: { selected, around, guests },
    }),
  }, WindowBox))
  const onShown: AskInEditorInjected['onShown'] = file => comments.show(file)
  ctx.slots.inject('md-editor.file.side', () => ctx.slots.register({
    name: 'md-editor.file.side',
    id: 'quick-chat.window',
    locale: NS,
    inject: (): AskInEditorInjected => ({ ask: askHere, onShown }),
  }, AskInEditor))
  ctx.slots.inject('conversation.chat.selection-actions', () => ctx.slots.register({
    name: 'conversation.chat.selection-actions',
    id: 'quick-chat.window',
    locale: NS,
    inject: (): AskInConversationInjected => ({ ask: askHere, titleOf: session => sessions.list.getSnapshot().byId[session]?.displayTitle ?? '' }),
  }, AskInConversation))
}
