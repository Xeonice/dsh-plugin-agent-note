/** The conversation in the box: dsh's field to write in, and above that one line of what was said last, or all of it. */
import { useContext, useEffect, useRef, useState, useSyncExternalStore, type MouseEvent, type PointerEvent } from 'react'
import { IconChevronUpOutlineRegular, IconCloseOutlineRegular, IconRightUpOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { SessionReference } from '@deepseek-ai/dsh-api-session-controller/client'
import type { ConversationViewsProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { InjectFace, PropsRenderFactories, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { isFromUser } from '../../../../md-comments/src/shared-with-plugins/client/inbox.ts'
import { waitingIn, type Source, type Talk, type Waiting } from '../sending/conversations.ts'
import { talkFailure } from '../sending/failure.ts'
import { lastWords, type LastWords, type Reading } from './last-words.ts'
import { InField, IsWhole, type Desk } from './desk.ts'
import { OPENS_ITSELF } from '../../shared-with-plugins/client/opens-itself.ts'
import { Over } from './over.ts'
import type { Setting } from '../../shared-with-plugins/client/setting.ts'
import type { ChatTranslate } from './words.ts'

interface Shown {
  /** Id of what the box is over. */
  readonly over: string
  /** All of it, and not only what was said last. */
  readonly isOpen: boolean
  /** What was said last shows. */
  readonly isFollowed: boolean
  /** What the box puts into dsh's field. */
  readonly desk: Desk
  /** Another one for each message the user sends there. What comes of it is what they want to see. */
  readonly latest: object | undefined
  readonly setting: Pick<Setting, 'opensBeside'>
  /** Undefined when only what was said last can show here. */
  readonly onOpen: (() => void) | undefined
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
    'quick-chat.conversation': { kind: 'single'; scope: 'session'; owner: ConversationOwner }
  }

  interface SlotFactoryMap {
    /** The conversation in the box, for any page that has one. */
    'quick-chat.chat': {
      scope: 'root'
      props: ConversationOver
      inject: HeldInjected
      locale: 'quickChat'
      children: { 'quick-chat.conversation': { kind: 'single'; scope: 'session' } }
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

type HeldProps = ConversationOver & InjectFace<HeldInjected> & Pick<PropsRenderSlots<'quick-chat.conversation'>, 'renderSlot' | 'SessionProvider'> & { readonly t: ChatTranslate }

export function HeldConversation(props: HeldProps) {
  return <Held key={props.session} {...props} />
}

function Held({ session, talk, renderSlot, SessionProvider, t, ...shown }: HeldProps) {
  const { over, isOpen, isFollowed, desk, latest, setting, onOpen, onPage, onDismiss } = shown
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
      {renderSlot('quick-chat.conversation', { over, isOpen, isFollowed, desk, latest, setting, onOpen, onPage, onDismiss, waiting })}
    </SessionProvider>
  )
}

const subscribeNothing = (): (() => void) => () => {}

/**
 * dsh would keep what is in the field as begun in this conversation. As long as the field is in the box, that is what the user
 * has begun there, and is kept with the box. What they have begun on the page of the conversation stays as dsh has it.
 */
const NOT_KEPT = { bindDraftPersistence: () => () => {} }

/** Only the chat of what a conversation can show, as dsh's own page has the rest. The field below it stays as it is, whether this shows or not. */
function ChatView(props: ConversationViewsProps) {
  return useContext(IsWhole) ? <>{props.renderSlot('conversation.session', { view: 'chat', ...NOT_KEPT })}</> : null
}

export interface ConversationInjected {
  /** What dsh says about a failure that has a code. */
  reasonOf: (code: string) => string | undefined
  hooks: { reading: Source<Reading> }
}

type ConversationProps = PropsRuntime<'quick-chat.conversation'> & PropsRenderFactories & InjectFace<ConversationInjected> & { readonly t: ChatTranslate }

export function Conversation(props: ConversationProps) {
  return (
    <>
      {props.isFollowed && !props.isOpen && <Line {...props} />}
      <Whole {...props} />
    </>
  )
}

/** What dsh opens beside its own page of a conversation: files in messages, in answers and in what the agent did, what it changed, and its plans. */
const BESIDE = [
  '[class*="_fileLink"]', '[class*="_fileTargetLink"]', 'code > [class*="_fileMention"]', '[data-presented-file] > button', '[data-changed-files] button:not([aria-expanded])',
  '[data-plan-card]', `[data-ref-chip="file"]:not([${OPENS_ITSELF}] > *)`,
].join()

/**
 * In the box, the button for what the agent may do has only its icon, so pointing at it says the name.
 * That is put around the button: what dsh has to say about a mode is on the button itself, and goes before it.
 */
function nameAllowed({ target }: PointerEvent): void {
  const button = target instanceof Element ? target.closest("[data-slot='conversation.input.permission'] button") : null
  if (button?.parentElement) button.parentElement.title = button.getAttribute('aria-label') ?? ''
}

/** What dsh shows of a conversation, which it leaves to its host to find out how far that has come. */
function Whole({ useSession, renderFactorySlot, over, isOpen, desk, latest, setting: { opensBeside }, waiting, onPage, t }: ConversationProps) {
  const isSettling = useSession(({ openState, running, promptAttempted }) => openState === 'loading' && !running && !promptAttempted)
  const isThere = useSession(({ openState }) => openState === 'open')
  const talk = useRef<HTMLDivElement>(null)
  // dsh goes back to where the user was reading before.
  useEffect(() => {
    const scroller = talk.current?.querySelector('[data-conversation-scroll]')
    if (latest === undefined || !isThere || !isOpen || !scroller) return
    scroller.scrollTop = scroller.scrollHeight
    // dsh goes on from there with what comes, once it knows. By the time the browser says so, there may be more already.
    scroller.dispatchEvent(new Event('scroll'))
  }, [isThere, isOpen, latest])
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
    <Over value={over}>
      {isOpen && waiting === 'there' && <button type="button" className="quick-chat-plan" onClick={onPage}>{t('box.plan')}<IconRightUpOutlineRegular size={14} /></button>}
      <div ref={talk} className="quick-chat-talk" onClickCapture={opensBeside ? undefined : divert} onPointerOver={nameAllowed}>
        <InField value={desk}>
          <IsWhole value={isOpen}>
            {renderFactorySlot('conversation.content', {
              variant: 'embedded', phase: isSettling ? 'settling' : 'active', hero: false, onWorkspaceSelected: async () => {},
            }, { slots: { views: ChatView } })}
          </IsWhole>
        </InField>
      </div>
    </Over>
  )
}

function Line({ useSession, useChat, useProjection, waiting, onOpen, onPage, onDismiss, useReading, reasonOf, t }: ConversationProps) {
  const { running, openState, openError } = useSession(value => value)
  const chat = useChat(value => value)
  const reading = useReading(value => value)
  // What was added while the agent was at work, and had not got there by the time it was stopped.
  const isUnread = useProjection('inbox')?.['next-step'].some(isFromUser) === true && !running
  const isAsking = waiting !== undefined
  const isRunning = running && !isAsking
  const text = waiting === 'there' ? t('box.plan')
    : isAsking ? t('box.asking')
    : openState === 'error' ? talkFailure(openError, t)
    : openState === 'loading' ? t(running ? 'box.working' : 'chat.loading')
    : textOf(lastWords(chat, running, reading), running, isUnread, reasonOf, t)
  // A plan is only to be read on the page of the conversation.
  const show = waiting === 'there' ? undefined : onOpen
  return (
    <div className="quick-chat-line" data-running={isRunning || undefined} data-asking={isAsking || undefined}>
      {isRunning && <i className="quick-chat-busy" />}
      <button type="button" title={t(show === undefined ? 'chat.open' : 'box.open')} aria-live={isRunning ? 'off' : 'polite'} onClick={show ?? onPage}>{text}</button>
      {onOpen !== undefined && <button type="button" className="quick-chat-icon" title={t('box.open')} aria-label={t('box.open')} onClick={onOpen}><IconChevronUpOutlineRegular size={16} /></button>}
      {!running && <button type="button" className="quick-chat-icon" title={t('box.dismiss')} aria-label={t('box.dismiss')} onClick={onDismiss}><IconCloseOutlineRegular size={16} /></button>}
    </div>
  )
}

function textOf({ text, doing, end, failure }: LastWords, isRunning: boolean, isUnread: boolean, reasonOf: ConversationInjected['reasonOf'], t: ChatTranslate): string {
  if (doing !== undefined) return doing
  if (isRunning) return text || t('box.working')
  if (failure !== undefined) {
    const error = failure.code === undefined ? failure.message : reasonOf(failure.code) ?? failure.message
    const text = error === '' ? t('box.failed') : t('box.failedWith', { error })
    return isUnread ? t('box.along', { text }) : text
  }
  if (isUnread) return t('box.unread')
  return end === undefined ? text || t('box.quiet') : t(`box.${end}`, { text })
}
