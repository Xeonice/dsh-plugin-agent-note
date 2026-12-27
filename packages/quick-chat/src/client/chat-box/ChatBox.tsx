/**
 * The message box over whatever the user looks at. It is dsh's own field to write in, with what goes with the message, and
 * where that goes. Above that it says what the agent is doing, or what it has answered, and all of the conversation once
 * something is sent, or on demand.
 */
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import {
  FileTypeIcon, IconChevronDownOutlineRegular, IconChevronUpOutlineRegular, IconPlusOutlineRegular, IconRightUpOutlineRegular,
  IconStopFillRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { waitingIn, workspaceFor, type Talk } from '../sending/conversations.ts'
import type { Target } from '../../shared-with-plugins/client/outgoing.ts'
import { NOTHING, forgetWritten, keepWritten, writtenIn, type Written } from '../../shared-with-plugins/client/written.ts'
import type { BoxField } from '../../shared-with-plugins/client/clear-of.ts'
import { deliver } from '../sending/deliver.ts'
import type { DshInput } from '../sending/dsh-input.ts'
import { reasonOf, talkFailure } from '../sending/failure.ts'
import { added, fileOf, pathOf } from './added.ts'
import { useWaiting, type ConversationOver } from './Conversation.tsx'
import type { Desk } from './desk.ts'
import { taken } from './dsh-field.ts'
import { FIELD, useFieldEvents } from './field-events.ts'
import { SEND } from './icons.tsx'
import { withKept, type Kept } from '../../shared-with-plugins/client/kept.ts'
import { Grip, Movable } from './Movable.tsx'
import { addressOf } from './picture.ts'
import { readAlong } from './read-along.ts'
import type { Setting } from '../../shared-with-plugins/client/setting.ts'
import type { Enclosure, FindUnderneath, Subject } from '../../shared-with-plugins/client/subject.ts'
import { sorted } from './tags/sorted.ts'
import { Tags } from './tags/Tags.tsx'
import { TargetMenu } from './TargetMenu.tsx'
import { ARRIVED, answered, calmed, closed, early, failed, got, hinted, opened, pressed, turned } from './visit.ts'
import { boxNow, goalOf } from './what-shows.ts'
import type { ChatTranslate } from './words.ts'

export interface ChatBoxProps {
  readonly subject: Subject
  readonly talk: Talk
  /** The same for as long as the page is there. */
  readonly kept: Kept
  readonly setting: Setting
  /** Undefined when nothing has to come out from behind the box. */
  readonly findUnderneath: FindUnderneath | undefined
  /** The field, for whoever wants the user to go on writing there. */
  readonly field: RefObject<BoxField | null>
  /** Show a conversation where dsh shows conversations. */
  readonly onOpen: (session: string) => void
  readonly conversation: (over: ConversationOver) => ReactNode
  readonly t: ChatTranslate
}

export function ChatBox({ subject, talk, kept, setting, findUnderneath, field, onOpen, conversation, t }: ChatBoxProps) {
  const { id, root, last, invite, withoutTools, onSession } = subject
  const { place, offer, onFile, onPutAway, isInTheWay, shownByDsh } = setting
  const sessions = useSyncExternalStore(talk.sessions.subscribe, talk.sessions.getSnapshot)
  const workspaces = useSyncExternalStore(talk.workspaces.subscribe, talk.workspaces.getSnapshot)
  useSyncExternalStore(talk.chosen.subscribe, talk.chosen.getSnapshot)
  useSyncExternalStore(talk.blanks.subscribe, talk.blanks.getSnapshot)
  const followed = useSyncExternalStore(talk.followed.subscribe, () => talk.followed.of(id))
  const state = useSyncExternalStore(talk.sends.subscribe, () => talk.sends.of(id))
  const pictures = useSyncExternalStore(kept.pictures.subscribe, () => kept.pictures.of(id))
  const files = useSyncExternalStore(kept.files.subscribe, () => kept.files.of(id))
  const [text, setText] = useState(() => writtenIn(kept.typed, id).text)
  /** Its id by the time something is done. */
  const now = useRef(id)
  now.current = id
  /** The files that are being read. A message waits for them. */
  const reading = useRef(Promise.resolve())
  const chooser = useRef<HTMLInputElement>(null)
  const plain = useRef<HTMLTextAreaElement>(null)
  const box = useRef<HTMLElement>(null)

  const goal = goalOf(subject, talk.chosen.targetOf(id, last), shownByDsh, sessions, workspaces)
  const { isReady, target, session, isRunning } = goal
  const waiting = useWaiting(talk, session)
  const isSent = session !== undefined && talk.chosen.isSent(id, session)
  const [visit, step] = useState(() => setting.isOpenAtFirst && (isSent || session !== undefined && followed?.includes(session) === true) ? opened(ARRIVED) : ARRIVED)
  const { isOpen, isFollowed, isSending, canSend, canStop, isInVain, isAtWork, news, placeholder, isSeen, isDone } = boxNow({
    goal, subject, followed, state, isSent, waiting, sessions, isWanted: visit.isWanted, text, added: pictures.length + files.length,
  })

  /** The conversation whose field is in the box: before anything is said, an empty one. */
  const workspace = isReady && 'workspace' in target ? target.workspace : undefined
  const blank = talk.blanks.in(workspace, shownByDsh)
  const before = useRef<string>(undefined)
  // Once it has the message it is not empty any more, and until all is done it is not yet the one that was chosen.
  const seat = session ?? blank ?? (isSending ? before.current : undefined)
  useEffect(() => { before.current = seat }, [seat])
  useEffect(() => { if (workspace !== undefined && seat === undefined) void talk.blanks.prepare(workspace) }, [workspace, seat, shownByDsh, talk])
  /** Whether dsh has something else where its field is, as a question the user is to answer. */
  const hasCard = useSyncExternalStore(talk.pending.subscribe, () => seat !== undefined && talk.pending.getSnapshot().has(seat))
  const [hasField, setHasField] = useState(false)
  // Without dsh's field there is one of the box's own, for text only.
  const isPlain = !hasField || hasCard || seat === undefined
  const input = useMemo(() => {
    if (isPlain) return undefined
    try { return talk.inputOf(seat) } catch { return undefined }
  }, [isPlain, seat, talk])

  useEffect(() => { talk.chosen.settle(id, last) }, [id, last, talk])
  useEffect(() => { if (isAtWork && session !== undefined) talk.follow(id, session) }, [id, isAtWork, session, talk])
  useEffect(() => { if (news !== undefined) onSession?.(news) }, [news])
  useEffect(() => { step(answered) }, [waiting])
  const read = isOpen ? session : undefined
  useEffect(() => read === undefined ? undefined : readAlong(talk, read), [read, talk])
  // The user has turned to it on dsh's own page.
  useEffect(() => { if (shownByDsh !== undefined) talk.leave(id, shownByDsh) }, [id, shownByDsh, talk])

  /** Another one each time it is drawn, so that whatever goes on for long has the one of that time. */
  const latest = useRef({ input, isSending })
  latest.current = { input, isSending }
  const wantsFocus = useRef(false)
  const focus = useCallback((): void => {
    const { input } = latest.current
    wantsFocus.current = input === undefined && plain.current?.checkVisibility() !== true
    if (input === undefined) plain.current?.focus()
    else input.focus()
  }, [])
  useImperativeHandle(field, () => ({ focus, get box() { return box.current! } }), [focus])
  // What the user has begun goes into the field that is there, and they go on in that. It says what they write from then on.
  useLayoutEffect(() => {
    if (input === undefined || seat === undefined) return
    const isWriting = document.activeElement === plain.current
    let last = writtenIn(kept.typed, now.current)
    const leave = talk.seats.take(seat, input, last, (written) => {
      if (written.text === last.text && written.references.length === last.references.length) return
      last = written
      write(written)
    })
    if (isWriting || wantsFocus.current) focus()
    return () => { if (leave()) taken.add() }
  }, [input, seat, focus, kept, talk])
  useLayoutEffect(() => {
    if (input !== undefined) return
    if (wantsFocus.current || isIn(box.current, FIELD)) focus()
  }, [input, focus])
  // What was sent is no longer there to write on, also when the page has shown something else meanwhile.
  useEffect(() => {
    if (isSending) return
    const written = writtenIn(kept.typed, id)
    setText(written.text)
    if (latest.current.input !== undefined && latest.current.input.written.text !== written.text) latest.current.input.put(written)
  }, [id, isSending])

  const write = (written: Written): void => {
    setText(written.text)
    keepWritten(kept.typed, now.current, written)
    calm()
  }
  /** Take back what is said about the last try. */
  function calm(): void {
    step(calmed)
    if (talk.sends.of(now.current)?.isGoing === false) talk.sends.put(now.current, undefined)
  }
  const pick = (next: Target): void => {
    if ('session' in next && next.session === shownByDsh) {
      handOver(next.session)
      return
    }
    // Of what the user has seen there is nothing left in a box that is put away. Another one shows a line of it, until they take that away.
    if (onPutAway !== undefined && session !== undefined && isSeen) talk.unfollow(id, session)
    talk.chosen.choose(id, last, next)
    step(turned)
    calm()
    focus()
  }
  /** Go on in dsh's own field, with all that is in the box. */
  const handOver = (session: string): void => {
    try {
      talk.inputOf(session).append(writtenIn(kept.typed, id))
      talk.attach(session, [...pictures.map(fileOf), ...files.map(fileOf)])
      subject.onHandOver?.(session)
    } catch (cause: unknown) {
      step(failed(talkFailure(cause, t)))
      return
    }
    forgetWritten(kept.typed, id)
    latest.current.input?.put(NOTHING)
    kept.pictures.takeOut(id, pictures)
    kept.files.takeOut(id, files)
    // What comes in its place may want the focus.
    flushSync(() => { onPutAway?.() })
    talk.focus(session)
  }
  const dismiss = (session: string): void => {
    talk.unfollow(id, session)
    talk.read(session)
    if (visit.isWanted) step(closed)
    focus()
  }
  const open = (): void => {
    step(opened)
    focus()
  }
  const close = (): void => {
    step(closed)
    // The user has seen what it said.
    if (session !== undefined && !isRunning) talk.unfollow(id, session)
    focus()
  }
  const putAway = onPutAway && ((): void => {
    if (session !== undefined && isDone) talk.leave(id, session)
    // What the user has begun to say goes there all the same, whenever they come back to it.
    else if (session !== undefined && isSeen) talk.unfollow(id, session)
    onPutAway()
  })
  // Before the user sees it there.
  useLayoutEffect(() => { if (isInTheWay) putAway?.() }, [isInTheWay])
  // With the page, a box that would be put away goes as well, and there is no news in it when the user is back.
  const isPast = onPutAway !== undefined && isSeen ? session : undefined
  useEffect(() => {
    if (isPast === undefined) return
    const leave = (): void => { talk.unfollow(id, isPast) }
    window.addEventListener('pagehide', leave)
    return () => { window.removeEventListener('pagehide', leave) }
  }, [id, isPast, talk])
  /** @param folders - those of them that are none, and only have the name of one. */
  const add = (chosen: readonly File[], folders: readonly File[] = []): void => {
    calm()
    const [byPath, rest] = [onFile === undefined ? [] : chosen.flatMap(file => pathOf(file) ?? []), onFile === undefined ? chosen : chosen.filter(file => pathOf(file) === undefined)]
    for (const path of byPath) onFile?.(path)
    const read = async (): Promise<void> => {
      try {
        const own = await added(rest.filter(file => !folders.includes(file)))
        kept.pictures.add(now.current, own.pictures)
        if (talk.uploads !== undefined) kept.files.add(now.current, own.files)
        if (rest.some(file => folders.includes(file))) step(failed(t('box.notFolder')))
        else if (talk.uploads === undefined && own.files.length > 0) step(failed(t('send.error.files')))
      } catch (cause: unknown) {
        step(failed(reasonOf(cause)))
      }
    }
    const [before, adding] = [reading.current, read()]
    reading.current = before.then(() => adding)
    focus()
  }
  const stop = async (session: string): Promise<void> => {
    // The button goes once the agent has stopped.
    focus()
    try {
      await talk.stop(session)
    } catch (cause: unknown) {
      step(failed(talkFailure(cause, t)))
    }
  }
  const send = async (): Promise<void> => {
    if (!canSend) return
    // The agent would get it after the answer only, and the user may take it for that.
    if (waiting !== undefined) {
      step(early(waiting === 'here' || !isFollowed))
      return
    }
    if (input !== undefined && await command(input)) return
    const written = writtenIn(kept.typed, id)
    await deliver(talk, id, 'session' in target ? target : { ...target, blank }, async (where) => {
      step(pressed(session !== undefined))
      await reading.current
      const said = input === undefined ? written.text : await input.say(written)
      return withKept(await subject.pack(said, where), kept, where, (to) => { goOnIn(where(), to) })
    }, t)
  }
  /** A conversation has something about it now. */
  const goOnIn = (id: string, session: string): void => {
    talk.chosen.sentTo(id, last, session)
    talk.follow(id, session)
    talk.blanks.spend(session)
    step(got(session, waitingIn(talk.pending.getSnapshot().get(session)) !== undefined))
  }
  /** What begins with a `/` can be for dsh to do. @returns whether it was. */
  const command = async (input: DshInput): Promise<boolean> => {
    if (!input.mayBeCommand) return false
    const sending = talk.begin(id)
    if (sending === undefined || seat === undefined) return true
    let failure: string | undefined
    try {
      const kind = await input.command()
      if (kind === undefined) return false
      if (kind === 'done') input.put(NOTHING)
      else {
        step(pressed(session !== undefined))
        // Why it did not work, dsh says above its field.
        if (!await input.run()) return true
        goOnIn(sending.id, seat)
      }
      if (all.some(({ isByItself }) => isByItself !== true)) step(hinted(t('box.notAlong')))
      return true
    } catch (cause: unknown) {
      failure = talkFailure(cause, t)
      return true
    } finally {
      talk.finish(sending, failure)
    }
  }
  /** Leave out something that would go with the message. */
  const drop = (gone: readonly Enclosure[]): void => {
    for (const { onDrop } of gone) onDrop()
    // It may have been because of that.
    calm()
    focus()
  }

  // A question that comes meanwhile may have a field that takes the focus. What the user is writing would go on in there,
  // and the Enter for it would send that off as the answer.
  useEffect(() => {
    if (!isOpen || session === undefined) return
    const questionNow = (): unknown => talk.pending.getSnapshot().get(session)
    let last = questionNow()
    return talk.pending.subscribe(() => {
      const [before, question] = [last, questionNow()]
      last = question
      const inside = box.current?.querySelector<HTMLElement>('.quick-chat-talk')
      const { activeElement } = document
      if (question === undefined || question === before || !inside || activeElement === document.body || inside.contains(activeElement) && !isIn(inside, FIELD)) return
      // To give it back afterwards would be too late for a word that is being composed.
      inside.inert = true
      requestAnimationFrame(() => { requestAnimationFrame(() => { inside.inert = false }) })
    })
  }, [isOpen, session, talk])
  // Files that were pasted while the focus was nowhere go to the field of dsh's that had it last.
  useEffect(() => {
    if (input === undefined || seat === undefined) return
    const own = new Set<string>(input.attached)
    return input.subscribe(() => {
      const fresh = new Set(input.attached.filter(id => !own.has(id)))
      if (fresh.size === 0) return
      // It tells of each one that goes.
      for (const id of fresh) own.add(id)
      takeIn.current(talk.detach(seat, id => !fresh.has(id)))
    })
  }, [input, seat, talk])
  const takeIn = useRef(add)
  takeIn.current = add
  useFieldEvents(box, {
    isLocked: () => latest.current.isSending,
    onFiles: (files, folders) => { takeIn.current(files, folders) },
    onEnter: () => { if (latest.current.input?.takesEnter() !== true) void send() },
  })

  const failure = visit.problem ?? (state?.isGoing === false ? state.failure : undefined)
  const all: readonly Enclosure[] = [
    ...subject.enclosures.filter(({ kind }) => kind === undefined),
    ...pictures.map((picture): Enclosure => ({ id: picture.id, icon: <img src={addressOf(picture)} alt="" />, label: picture.name, isEnough: true, onDrop: () => { kept.pictures.takeOut(now.current, [picture]) } })),
    ...files.map((file): Enclosure => ({ id: file.id, icon: <i className="quick-chat-type"><FileTypeIcon path={file.name} size={14} /></i>, label: file.name, isEnough: true, onDrop: () => { kept.files.takeOut(now.current, [file]) } })),
    ...subject.enclosures.filter(({ kind }) => kind !== undefined),
  ]
  const controls = (
    <>
      {failure !== undefined && <p role="alert">{failure}</p>}
      {failure === undefined && visit.hint !== undefined && <p role="status">{visit.hint}</p>}
      {visit.isEarly && waiting !== undefined && <p role="status">{t('box.tooEarly')}</p>}
      {isInVain && withoutTools !== undefined && (
        <p role="status">
          {withoutTools}{' '}
          <button type="button" className="quick-chat-action" onClick={() => { pick({ workspace: workspaceFor(root, sessions, workspaces) }) }}>{t('send.useNew')}</button>
        </p>
      )}
      <Tags sorted={sorted(all)} offer={offer} disabled={isSending} onDrop={drop} t={t} />
      {(!canStop || canSend) && (
        <button key="send" type="button" className="quick-chat-go" title={t(isSending ? 'send.going' : 'box.send')} aria-label={t(isSending ? 'send.going' : 'box.send')} disabled={!canSend} onClick={() => { void send(); focus() }}>
          {isSending ? <i className="quick-chat-busy" /> : SEND}
        </button>
      )}
      {/* The second press of a double click is still for what was there before it. */}
      {canStop && <button key="stop" type="button" className="quick-chat-go" data-stop="" title={t('box.stop')} aria-label={t('box.stop')} onClick={({ detail }) => { if (detail < 2) void stop(session!) }}><IconStopFillRegular size={14} /></button>}
      <span className="quick-chat-to">{isReady && <TargetMenu talk={talk} root={root} target={target} shownByDsh={shownByDsh} disabled={isSending} onPick={pick} t={t} />}</span>
      <span className="quick-chat-away">
        {!isOpen && !isFollowed && session !== undefined && <button type="button" className="quick-chat-icon" title={t('box.open')} aria-label={t('box.open')} onClick={open}><IconChevronUpOutlineRegular size={16} /></button>}
        {putAway !== undefined && <PutAway label={t('box.putAway')} onPress={putAway} />}
      </span>
    </>
  )
  const onField = useCallback((isThere: boolean): void => { setHasField(isThere) }, [])
  const desk = useMemo((): Desk => ({ controls: isPlain ? undefined : controls, onField }), [isPlain, controls, onField])
  const says = placeholder === undefined ? invite : t(placeholder)
  return (
    <Movable box={box} place={place} findUnderneath={findUnderneath} hasFade={setting.hasFade}>
      <section
        ref={box}
        className="quick-chat-box"
        aria-label={t('box.label')}
        data-open={isOpen || undefined}
        data-plain={isPlain || undefined}
        data-sending={isSending || undefined}
        style={{ '--quick-chat-says': JSON.stringify(says) } as CSSProperties}
        onKeyDown={(event) => {
          const { key, target, currentTarget, nativeEvent, keyCode } = event
          // A menu of the box is elsewhere on the page. That, and what dsh asks in a conversation, may have used the key.
          if (key !== 'Escape' || event.defaultPrevented || nativeEvent.isComposing || keyCode === 229 || !(target instanceof Node) || !currentTarget.contains(target) || putAway === undefined && !isOpen) return
          event.preventDefault()
          event.stopPropagation()
          ;(putAway ?? close)()
        }}
      >
        {isOpen && session !== undefined && (
          <header>
            <h2>{sessions.ids.flatMap(id => id === session ? sessions.byId[id]?.displayTitle ?? [] : [])[0]}</h2>
            <button type="button" className="quick-chat-icon" title={t('chat.open')} aria-label={t('chat.open')} onClick={() => { onOpen(session) }}><IconRightUpOutlineRegular size={16} /></button>
            <PutAway label={t('box.close')} onPress={close} />
          </header>
        )}
        {seat !== undefined && conversation({ over: id, session: seat, isOpen, isFollowed, desk, latest: visit.latest?.to === session ? visit.latest : undefined, setting, onOpen: session === undefined ? undefined : open, onPage: () => { onOpen(seat) }, onDismiss: () => { dismiss(seat) } })}
        <div className="quick-chat-plain" hidden={!isPlain}>
          <button type="button" className="quick-chat-icon" title={t('box.add')} aria-label={t('box.add')} onClick={() => { chooser.current?.click() }}><IconPlusOutlineRegular size={16} /></button>
          <textarea
            ref={plain}
            rows={1}
            value={text}
            readOnly={isSending}
            aria-label={t('box.label')}
            placeholder={says}
            onChange={(event) => { write({ text: event.target.value, references: writtenIn(kept.typed, id).references }) }}
          />
          {isPlain && controls}
        </div>
        <input ref={chooser} type="file" multiple hidden />
        <Grip box={box} place={place} findUnderneath={findUnderneath} t={t} />
      </section>
    </Movable>
  )
}

/** Whether the user writes in something of this kind in there. */
const isIn = (element: Element | null, selector: string): boolean => document.activeElement?.matches(selector) === true && element?.contains(document.activeElement) === true

function PutAway({ label, onPress }: { label: string; onPress: () => void }) {
  return <button type="button" className="quick-chat-icon" title={label} aria-label={label} onClick={onPress}><IconChevronDownOutlineRegular size={16} /></button>
}
