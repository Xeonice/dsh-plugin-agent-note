/** The conversation in the message box over a note: one line of it, or all that dsh shows of it. */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react'
import { IconChevronUpOutlineRegular, IconCloseOutlineRegular, IconRightUpOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { SessionReference } from '@deepseek-ai/dsh-api-session-controller/client'
import type { ConversationViewsProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { InjectFace, PropsLocale, PropsRenderFactories, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { isFromUser } from '../../../../md-comments/src/shared-with-plugins/client/ignored.ts'
import type { NoteList } from '../../both/contract.ts'
import { titleIn } from '../begun.ts'
import { lastWords } from './last-words.ts'
import type { Library } from '../library.ts'
import type { Translate } from '../locales.ts'
import { noteCall } from '../in-conversations/note-call.ts'
import { waitingIn, type Talk, type Waiting } from '../sending/conversations.ts'
import { talkFailure } from '../sending/failure.ts'
import { plainWith } from './titles.ts'
import { BesideNote, nameIn } from '../in-conversations/ToolCards.tsx'

interface Shown {
  /** The note it is over. */
  readonly path: string
  /** All of it, and not only what was said last. */
  readonly isOpen: boolean
  /** Another one for each message the user sends there. What comes of it is what they want to see. */
  readonly latest: object | undefined
  readonly onOpen: () => void
  /** Show it where dsh shows conversations. */
  readonly onPage: () => void
  /** The user has seen what was said last. */
  readonly onDismiss: () => void
}

export interface ConversationOver extends Shown {
  readonly session: string
}

interface ConversationOwner extends Shown {
  /** What the agent waits for, if it waits for the user. */
  readonly waiting: Waiting | undefined
}

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface SlotMap {
    /** The conversation itself. A slot, as dsh hands a conversation down to those only. */
    'agent-note.conversation': { kind: 'single'; scope: 'session'; owner: ConversationOwner }
  }

  interface SlotFactoryMap {
    /** The conversation over a note, for any page that shows one. */
    'agent-note.chat': {
      scope: 'root'
      props: ConversationOver
      inject: HeldInjected
      locale: 'agentNote'
      children: { 'agent-note.conversation': { kind: 'single'; scope: 'session' } }
    }
  }
}

export interface HeldInjected {
  talk: Talk
}

/** What an agent waits for in a conversation, if it waits for the user. That it has gone on without an answer, only the question itself says. */
export function useWaiting(talk: Talk, session: string | undefined): Waiting | undefined {
  const pending = useSyncExternalStore(talk.pending.subscribe, () => session === undefined ? undefined : talk.pending.getSnapshot().get(session))
  return useSyncExternalStore(pending?.subscribe ?? subscribeNothing, () => waitingIn(pending))
}

type HeldProps = ConversationOver & InjectFace<HeldInjected> & Pick<PropsRenderSlots<'agent-note.conversation'>, 'renderSlot' | 'SessionProvider'> & PropsLocale<'agentNote'>

export function HeldConversation(props: HeldProps) {
  return <Held key={props.session} {...props} />
}

function Held({ session, talk, renderSlot, SessionProvider, t, path, isOpen, latest, onOpen, onPage, onDismiss }: HeldProps) {
  const waiting = useWaiting(talk, session)
  const [held, setHeld] = useState<SessionReference>()
  const [failure, setFailure] = useState<unknown>()
  useEffect(() => {
    let reference: SessionReference | undefined
    try {
      reference = talk.hold(session)
      setHeld(reference)
      reference.ready.catch((cause: unknown) => { if (reference !== undefined) setFailure(cause) })
    } catch (cause: unknown) {
      setFailure(cause)
    }
    return () => {
      reference?.release()
      reference = undefined
    }
  }, [session, talk])
  if (failure !== undefined) return <p role="alert">{talkFailure(failure, t)}</p>
  if (held === undefined) return undefined
  return (
    <SessionProvider session={held}>
      {renderSlot('agent-note.conversation', { path, isOpen, latest, onOpen, onPage, onDismiss, waiting })}
    </SessionProvider>
  )
}

const subscribeNothing = (): (() => void) => () => {}

/** Only the chat of what a conversation can show, as dsh's own page has the rest. */
function ChatView(props: ConversationViewsProps) {
  return <>{props.renderSlot('conversation.session', { view: 'chat' })}</>
}

export interface ConversationInjected {
  /** What dsh says about a failure that has a code. */
  reasonOf: (code: string) => string | undefined
  hooks: { library: Library }
}

type ConversationProps = PropsRuntime<'agent-note.conversation'> & PropsRenderFactories & InjectFace<ConversationInjected> & PropsLocale<'agentNote'>

export function Conversation(props: ConversationProps) {
  return props.isOpen ? <Whole {...props} /> : <Line {...props} />
}

/** What dsh opens beside its own page of a conversation: files in messages, in answers and in what the agent did, what it changed, and its plans. */
const BESIDE = [
  '[class*="_fileLink"]', '[class*="_fileTargetLink"]', 'code > [class*="_fileMention"]', '[data-presented-file] > button', '[data-changed-files] button:not([aria-expanded])',
  '[data-plan-card]', '[data-ref-chip="file"]:not([data-agent-note-name] > *)',
].join()

/** What dsh shows of a conversation, which it leaves to its host to find out how far that has come. The box has the message field. */
function Whole({ useSession, renderFactorySlot, path, latest, waiting, onPage, t }: ConversationProps) {
  const isSettling = useSession(({ openState, running, promptAttempted }) => openState === 'loading' && !running && !promptAttempted)
  const isThere = useSession(({ openState }) => openState === 'open')
  const talk = useRef<HTMLDivElement>(null)
  // dsh goes back to where the user was reading before.
  useEffect(() => {
    const scroller = talk.current?.querySelector('[data-conversation-scroll]')
    if (latest === undefined || !isThere || !scroller) return
    scroller.scrollTop = scroller.scrollHeight
    // dsh goes on from there with what comes, once it knows. By the time the browser says so, there may be more already.
    scroller.dispatchEvent(new Event('scroll'))
  }, [isThere, latest])
  const divert = (event: MouseEvent): void => {
    const { target } = event
    if (!(target instanceof Element)) return
    if (target.closest('button')?.matches(BESIDE) === true) {
      // There is no room for that here, and dsh would say that it failed.
      event.stopPropagation()
      onPage()
    } else if (target.closest('a[target="_blank"]') !== null) {
      // dsh has a browser of its own there. The user's opens it by itself.
      event.stopPropagation()
    }
  }
  return (
    <BesideNote value={path}>
      {waiting === 'there' && <button type="button" className="agent-note-plan" onClick={onPage}>{t('box.plan')}<IconRightUpOutlineRegular size={14} /></button>}
      <div ref={talk} className="agent-note-talk" onClickCapture={divert}>
        {renderFactorySlot('conversation.content', {
          variant: 'embedded', phase: isSettling ? 'settling' : 'active', hero: false, onWorkspaceSelected: async () => {},
        }, { slots: { views: ChatView } })}
      </div>
    </BesideNote>
  )
}

function Line({ useSession, useChat, useProjection, waiting, onOpen, onPage, onDismiss, useLibrary, reasonOf, t }: ConversationProps) {
  const { running, openState, openError } = useSession(value => value)
  const chat = useChat(value => value)
  const list = useLibrary(({ list }) => list)
  // Kept, as the answer comes in many small steps.
  const plain = useMemo(() => plainWith(list, title => title === '' ? t('chat.untitled') : t('card.note', { title })), [list, t])
  // What was added while the agent was at work, and had not got there by the time it was stopped.
  const isUnread = useProjection('inbox')?.['next-step'].some(isFromUser) === true && !running
  const isAsking = waiting !== undefined
  const isRunning = running && !isAsking
  const text = waiting === 'there' ? t('box.plan')
    : isAsking ? t('box.asking')
    : openState === 'error' ? talkFailure(openError, t)
    : openState === 'loading' ? t(running ? 'box.working' : 'chat.loading')
    : textOf(lastWords(chat, running, plain), running, isUnread, list, reasonOf, t)
  // A plan is only to be read on the page of the conversation.
  const show = waiting === 'there' ? onPage : onOpen
  return (
    <div className="agent-note-line" data-running={isRunning || undefined} data-asking={isAsking || undefined}>
      {isRunning && <i className="agent-note-busy" />}
      <button type="button" title={t(waiting === 'there' ? 'chat.open' : 'box.open')} aria-live={isRunning ? 'off' : 'polite'} onClick={show}>{text}</button>
      <button type="button" className="md-editor-icon" title={t('box.open')} aria-label={t('box.open')} onClick={onOpen}><IconChevronUpOutlineRegular size={16} /></button>
      {!running && <button type="button" className="md-editor-icon" title={t('box.dismiss')} aria-label={t('box.dismiss')} onClick={onDismiss}><IconCloseOutlineRegular size={16} /></button>}
    </div>
  )
}

function textOf({ text, call, end, failure }: ReturnType<typeof lastWords>, isRunning: boolean, isUnread: boolean, list: NoteList | undefined, reasonOf: ConversationInjected['reasonOf'], t: Translate): string {
  if (call !== undefined) {
    const { doing, title } = noteCall(call.name, call.args, {}, undefined, path => list && titleIn(path)({ list }))
    return t(`card.${doing}.running`, { note: nameIn(doing, title, t) })
  }
  if (isRunning) return text || t('box.working')
  if (failure !== undefined) {
    const error = failure.code === undefined ? failure.message : reasonOf(failure.code) ?? failure.message
    const text = error === '' ? t('box.failed') : t('box.failedWith', { error })
    return isUnread ? t('box.along', { text }) : text
  }
  if (isUnread) return t('box.unread')
  return end === undefined ? text || t('box.quiet') : t(`box.${end}`, { text })
}
