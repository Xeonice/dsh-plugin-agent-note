/**
 * The message box over a note. It is one line to write to an agent in, with what the user has picked for it from the
 * note. Above that it says what the agent is doing, or what it has answered, and all of the conversation once something
 * is sent, or on demand.
 */
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react'
import {
  IconChevronDownOutlineRegular, IconChevronUpOutlineRegular, IconCloseOutlineRegular, IconPlusOutlineRegular, IconQuoteOutlineRegular,
  IconRightUpOutlineRegular, IconStopFillRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { pastedPictures, reasonText } from 'dsh-plugin-md-editor/client'
import type { SentUpTo, Thread } from '../../both/contract.ts'
import { COMMENT } from '../../../../md-comments/src/shared-with-plugins/client/icons.tsx'
import { cut } from '../../both/summary.ts'
import { begun, enclosed, keep, type Enclosed } from '../begun.ts'
import { useWaiting, type ConversationOver } from './Conversation.tsx'
import { SEND } from './icons.tsx'
import type { Translate } from '../locales.ts'
import { lastOf, outboundFor } from '../sending/message.ts'
import { Grip, Movable } from './Movable.tsx'
import { PICTURES, addressOf, pictureOf } from './picture.ts'
import { isThere, isWithoutTools, rootOf, targetFor, waitingIn, workspaceFor, type Talk, type Target } from '../sending/conversations.ts'
import { talkFailure } from '../sending/failure.ts'
import { TargetMenu } from './TargetMenu.tsx'

/** What a conversation is called after the first message in it. */
const MOST_NAME = 24

/** What the box needs to know about the note it is over. */
export interface OverNote {
  readonly path: string
  readonly title: string
  /** Whether there is a file yet, to keep something beside. */
  readonly hasFile: boolean
  /** The conversation the user has written to about it last. */
  readonly session: string | undefined
  /** Those that have asked something about it by themselves. */
  readonly askers: readonly string[]
  /** Comments that no conversation has got. */
  readonly threads: readonly Thread[]
  readonly field: RefObject<HTMLTextAreaElement | null>
  /** Save the note. Nothing is sent when that fails. */
  readonly prepare: () => Promise<void>
  /**
   * @param threads - with the last message of each that was sent.
   * @param where - tells where the note is by now.
   */
  readonly onSent: (session: string, threads: readonly SentUpTo[], where: () => string) => Promise<void>
  /** Another conversation is about the note now. */
  readonly onSession: (session: string) => void
  /** Show a conversation where dsh shows conversations. */
  readonly onOpen: (session: string) => void
  /** Show the comments. */
  readonly onComments: () => void
  /** Show a passage the user asks about. */
  readonly onPoint: (id: string) => void
}

interface NoteBoxProps extends OverNote {
  readonly talk: Talk
  readonly conversation: (over: ConversationOver) => ReactNode
  readonly t: Translate
}

export function NoteBox({ talk, conversation, path, title: written, hasFile, session: last, askers, threads, field, prepare, onSent, onSession, onOpen, onComments, onPoint, t }: NoteBoxProps) {
  const sessions = useSyncExternalStore(talk.sessions.subscribe, talk.sessions.getSnapshot)
  const workspaces = useSyncExternalStore(talk.workspaces.subscribe, talk.workspaces.getSnapshot)
  useSyncExternalStore(talk.chosen.subscribe, talk.chosen.getSnapshot)
  const followed = useSyncExternalStore(talk.followed.subscribe, () => talk.followed.of(path))
  const state = useSyncExternalStore(talk.sends.subscribe, () => talk.sends.of(path))
  const { quotes, pictures, without } = useSyncExternalStore(enclosed.subscribe, () => enclosed.of(path))
  const [text, setText] = useState(() => begun.get(path) ?? '')
  const [isWanted, setIsWanted] = useState(false)
  /** Whether the user has closed the box since they have pressed send. */
  const isClosed = useRef(false)
  /** What was sent last, until the user has closed the box over it, or turned to another conversation. */
  const [latest, setLatest] = useState<{ readonly to: string }>()
  /** The user wants to send something before they have answered the agent. */
  const [isEarly, setIsEarly] = useState(false)
  /** What did not work out besides sending. That goes on without it. */
  const [problem, setProblem] = useState<string>()
  /** Where the note is by the time something is done. */
  const now = useRef(path)
  now.current = path
  /** The pictures that are being read. A message waits for them. */
  const reading = useRef(Promise.resolve())
  const chooser = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLElement>(null)

  const isReady = sessions.phase === 'ready' && workspaces.phase === 'ready'
  const about = last === undefined ? askers : [last, ...askers]
  const chosen = talk.chosen.targetOf(path, last)
  const target: Target = chosen !== undefined && isThere(chosen, sessions, workspaces) ? chosen : targetFor(about, rootOf(path), sessions, workspaces)
  const session = isReady && 'session' in target ? target.session : undefined
  const isRunning = sessions.ids.some(id => id === session && sessions.byId[id]?.running === true)
  const isOpen = isWanted && session !== undefined
  const isFollowed = session !== undefined && followed?.includes(session) === true
  /** What it is at work on is shown here. Another conversation the user has chosen may be busy with something else. */
  const isBusy = isRunning && (isFollowed || isOpen)
  const waiting = useWaiting(talk, session)

  const isSending = state?.isGoing === true
  const going = threads.filter(({ id }) => !without.includes(id))
  const canSend = isReady && !isSending && (text.trim() !== '' || going.length > 0 || pictures.length > 0)
  /** Before the user has something to say, it is no matter to whom. */
  const isInVain = (canSend || quotes.length > 0) && !isSending && isWithoutTools(session, sessions)

  useEffect(() => { talk.chosen.settle(path, last) }, [last, path, talk])
  // Another one that is only chosen has nothing to do with the note before it is sent something.
  // While it is being sent something, that decides how it is shown.
  const isAtWork = isRunning && !isSending && session !== undefined && about.includes(session)
  useEffect(() => { if (isAtWork) talk.follow(path, session) }, [isAtWork, path, session, talk])
  // Beside a note without a file there is no place to keep that in yet.
  const news = hasFile && !isSending && session !== undefined && session !== last && talk.chosen.isSent(path, session) ? session : undefined
  useEffect(() => { if (news !== undefined) onSession(news) }, [news])
  useEffect(() => { setIsEarly(false) }, [waiting])
  // What was sent is no longer there to write on, also when the page has shown another note meanwhile.
  useEffect(() => { if (!isSending) setText(begun.get(path) ?? '') }, [isSending, path])

  const focus = (): void => { field.current?.focus() }
  const say = (text: string): void => {
    setText(text)
    keep(path, text)
  }
  /** Take back what is said about the last try. */
  const calm = (): void => {
    setProblem(undefined)
    if (talk.sends.of(path)?.isGoing === false) talk.sends.put(path, undefined)
  }
  const pick = (next: Target): void => {
    talk.chosen.choose(path, last, next)
    setLatest(undefined)
    calm()
    focus()
  }
  const dismiss = (session: string): void => {
    talk.unfollow(path, session)
    focus()
  }
  const close = (): void => {
    setIsWanted(false)
    setLatest(undefined)
    isClosed.current = true
    // The user has seen what it said.
    if (session !== undefined && !isRunning) talk.unfollow(path, session)
    focus()
  }
  const add = (files: readonly File[]): void => {
    calm()
    const read = async (): Promise<void> => {
      try {
        const added = await Promise.all(files.map(pictureOf))
        const taken = added.filter(picture => picture !== undefined)
        if (taken.length > 0) enclosed.change(now.current, { pictures: [...enclosed.of(now.current).pictures, ...taken] })
        if (taken.length < added.length) setProblem(t('error.NOT_AN_IMAGE'))
      } catch (cause: unknown) {
        setProblem(reasonText(cause, t))
      }
    }
    const [before, added] = [reading.current, read()]
    reading.current = before.then(() => added)
    focus()
  }
  const stop = async (session: string): Promise<void> => {
    // The button goes once the agent has stopped.
    focus()
    try {
      await talk.stop(session)
    } catch (cause: unknown) {
      setProblem(talkFailure(cause, t))
    }
  }
  const send = async (): Promise<void> => {
    if (!canSend) return
    // The agent would get it after the answer only, and the user may take it for that.
    if (waiting !== undefined) {
      setIsEarly(true)
      if (waiting === 'here' || !isFollowed) setIsWanted(true)
      return
    }
    const note = talk.begin(path)
    if (note === undefined) return
    isClosed.current = false
    // It is not open without a conversation, and does not open by itself as soon as there is one.
    if (session === undefined) setIsWanted(false)
    setProblem(undefined)
    let failure: string | undefined
    try {
      try {
        await reading.current
        await prepare()
      } catch (cause: unknown) {
        failure = t('send.unsaved', { error: reasonText(cause, t) })
        return
      }
      const title = written === '' ? t('chat.untitled') : written
      const [line = ''] = text.trim().split(/\s*[\r\n]+\s*/)
      const { quotes, pictures } = enclosed.of(note.path)
      const asked = quotes.map(({ passage: { exact, heading } }) => ({ passage: exact, ...heading === undefined ? {} : { heading } }))
      const sent = await talk.send(target, {
        ...outboundFor({ path: note.path, title: written, threads: going, asked, text }, t),
        pictures,
        name: going.length > 0 ? t('send.name', { title }) : line === '' ? t('box.name', { title }) : line.length > MOST_NAME ? `${cut(line, MOST_NAME)}…` : line,
      })
      begun.delete(note.path)
      enclosed.sent(note.path, { quotes, pictures })
      talk.chosen.sentTo(note.path, last, sent)
      talk.follow(note.path, sent)
      setLatest({ to: sent })
      // A question that is there by now can have a field, which would take the focus from what the user is writing.
      if (!isClosed.current && waitingIn(talk.pending.getSnapshot().get(sent)) === undefined) setIsWanted(true)
      await onSent(sent, lastOf(going), () => note.path)
    } catch (cause: unknown) {
      failure = talkFailure(cause, t)
    } finally {
      talk.finish(note, failure)
    }
  }

  const enclose = (change: Partial<Enclosed>): void => {
    enclosed.change(path, change)
    // It may have been because of what is taken out.
    calm()
    focus()
  }
  // A question that comes meanwhile may have a field that takes the focus. What the user is writing would go on in there,
  // and the Enter for it would send that off as the answer.
  useEffect(() => {
    if (!isOpen) return
    const questionNow = (): unknown => talk.pending.getSnapshot().get(session)
    let last = questionNow()
    return talk.pending.subscribe(() => {
      const [before, question] = [last, questionNow()]
      last = question
      const inside = box.current?.querySelector<HTMLElement>('.agent-note-talk')
      const { activeElement } = document
      if (question === undefined || question === before || !inside || activeElement === document.body || inside.contains(activeElement)) return
      // To give it back afterwards would be too late for a word that is being composed.
      inside.inert = true
      requestAnimationFrame(() => { requestAnimationFrame(() => { inside.inert = false }) })
    })
  }, [isOpen, session, talk])
  // dsh's own message field goes with the conversation, out of sight, and takes the files that are dropped on the page.
  const take = useRef(add)
  take.current = add
  useEffect(() => {
    if (!isOpen) return
    const kinds = ['dragenter', 'dragover', 'dragleave', 'drop'] as const
    // Whatever wants them for itself is further in, and dsh listens to the document.
    const { body } = document
    const divert = (event: DragEvent): void => {
      const { dataTransfer, type } = event
      if (dataTransfer?.types.includes('Files') !== true) return
      event.preventDefault()
      event.stopPropagation()
      if (type === 'drop') take.current([...dataTransfer.files])
    }
    for (const kind of kinds) body.addEventListener(kind, divert)
    return () => { for (const kind of kinds) body.removeEventListener(kind, divert) }
  }, [isOpen])

  // Comments that wait to be sent are no reason to leave out how to stop the agent. What the user writes is.
  const stops = isBusy && !isSending && text.trim() === '' && pictures.length === 0
  const failure = problem ?? (state?.isGoing === false ? state.failure : undefined)
  return (
    <Movable box={box}>
      <section
        ref={box}
        className="agent-note-box"
        aria-label={t('box.label')}
        data-open={isOpen || undefined}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes('Files')) return
          event.preventDefault()
          event.stopPropagation()
        }}
        onDrop={(event) => {
          const files = [...event.dataTransfer.files]
          if (files.length === 0) return
          event.preventDefault()
          event.stopPropagation()
          add(files)
        }}
      >
        {isOpen && (
          <header>
            <TargetMenu talk={talk} path={path} target={target} disabled={isSending} onPick={pick} t={t} />
            <button type="button" className="md-editor-icon" title={t('chat.open')} aria-label={t('chat.open')} onClick={() => { onOpen(session) }}><IconRightUpOutlineRegular size={16} /></button>
            <button type="button" className="md-editor-icon" title={t('box.close')} aria-label={t('box.close')} onClick={close}><IconChevronDownOutlineRegular size={16} /></button>
          </header>
        )}
        {(isOpen || isFollowed) && conversation({ path, session, isOpen, latest: latest?.to === session ? latest : undefined, onOpen: () => { setIsWanted(true); focus() }, onPage: () => { onOpen(session) }, onDismiss: () => { dismiss(session) } })}
        {failure !== undefined && <p role="alert">{failure}</p>}
        {isEarly && waiting !== undefined && <p role="status">{t('box.tooEarly')}</p>}
        {isInVain && (
          <p role="status">
            {t('send.noTools')}{' '}
            <button type="button" className="md-comments-action" onClick={() => { pick({ workspace: workspaceFor(rootOf(path), sessions, workspaces) }) }}>{t('send.useNew')}</button>
          </p>
        )}
        {(going.length > 0 || quotes.length > 0 || pictures.length > 0) && (
          <ul aria-label={t('box.enclosed')}>
            {going.length > 0 && (
              <Chip icon={COMMENT} label={t('chat.comments', { count: going.length })} drop={t('box.without')} onPress={onComments} onDrop={() => { enclose({ without: threads.map(({ id }) => id) }) }} />
            )}
            {quotes.map(({ id, passage: { exact } }) => (
              <Chip key={id} icon={<IconQuoteOutlineRegular size={14} />} label={exact.replace(/\s+/g, ' ').trim()} title={exact} drop={t('box.drop')} onPress={() => { onPoint(id) }} onDrop={() => { enclose({ quotes: quotes.filter(quote => quote.id !== id) }) }} />
            ))}
            {pictures.map(picture => (
              <Chip key={picture.id} icon={<img src={addressOf(picture)} alt="" />} label={picture.name} drop={t('box.drop')} onDrop={() => { enclose({ pictures: pictures.filter(({ id }) => id !== picture.id) }) }} />
            ))}
          </ul>
        )}
        <div className="agent-note-row">
          <button type="button" className="md-editor-icon" title={t('box.picture')} aria-label={t('box.picture')} onClick={() => { chooser.current?.click() }}><IconPlusOutlineRegular size={16} /></button>
          <textarea
            ref={field}
            rows={1}
            value={text}
            readOnly={isSending}
            aria-label={t('box.label')}
            placeholder={t(waiting !== undefined ? 'box.answerFirst' : going.length > 0 ? 'box.withComments' : isBusy ? 'box.more' : session !== undefined ? 'box.goOn' : 'box.ask')}
            onChange={(event) => {
              say(event.target.value)
              calm()
            }}
            onPaste={(event) => {
              const files = pastedPictures(event.clipboardData)
              if (files.length === 0) return
              event.preventDefault()
              add(files)
            }}
            onKeyDown={(event) => {
              // While the user picks a word, the keys are for that. Safari tells it by the code only.
              if (event.nativeEvent.isComposing || event.keyCode === 229) return
              if (event.key === 'Escape' && isOpen) {
                event.preventDefault()
                event.stopPropagation()
                close()
              } else if (event.key === 'Enter' && !event.shiftKey && !event.altKey) {
                event.preventDefault()
                void send()
              }
            }}
          />
          {!isOpen && isReady && <TargetMenu talk={talk} path={path} target={target} disabled={isSending} onPick={pick} t={t} />}
          {!isOpen && !isFollowed && session !== undefined && (
            <button type="button" className="md-editor-icon" title={t('box.open')} aria-label={t('box.open')} onClick={() => { setIsWanted(true); focus() }}><IconChevronUpOutlineRegular size={16} /></button>
          )}
          {(!stops || canSend) && (
            <button key="send" type="button" className="agent-note-go" title={t(isSending ? 'send.going' : 'box.send')} aria-label={t(isSending ? 'send.going' : 'box.send')} disabled={!canSend} onClick={() => { void send(); focus() }}>
              {isSending ? <i className="agent-note-busy" /> : SEND}
            </button>
          )}
          {stops && <button key="stop" type="button" className="agent-note-go" data-stop="" title={t('box.stop')} aria-label={t('box.stop')} onClick={() => { void stop(session!) }}><IconStopFillRegular size={14} /></button>}
        </div>
        <input
          ref={chooser}
          type="file"
          accept={PICTURES}
          multiple
          hidden
          onChange={(event) => {
            const files = [...event.target.files ?? []]
            // Choosing the same file again is a change too.
            event.target.value = ''
            if (files.length > 0) add(files)
          }}
        />
        <Grip box={box} t={t} />
      </section>
    </Movable>
  )
}

/** Something that goes with the message. */
function Chip({ icon, label, title = label, drop, onPress, onDrop }: {
  icon: ReactNode; label: string; title?: string; drop: string; onPress?: () => void; onDrop: () => void
}) {
  return (
    <li>
      <button type="button" title={title} disabled={onPress === undefined} onClick={onPress}>{icon}<span>{label}</span></button>
      <button type="button" title={drop} aria-label={`${drop}: ${label}`} onClick={onDrop}><IconCloseOutlineRegular size={12} /></button>
    </li>
  )
}
