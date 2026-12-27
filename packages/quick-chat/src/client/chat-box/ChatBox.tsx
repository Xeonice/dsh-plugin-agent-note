/**
 * The message box over whatever the user looks at. It is one line to write to an agent in, with what goes with that.
 * Above that it says what the agent is doing, or what it has answered, and all of the conversation once something is
 * sent, or on demand.
 */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type DragEvent as ReactDragEvent, type ReactNode, type RefObject } from 'react'
import {
  IconChevronDownOutlineRegular, IconChevronUpOutlineRegular, IconCloseOutlineRegular, IconRightUpOutlineRegular,
  IconStopFillRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { waitingIn, workspaceFor, type Talk } from '../sending/conversations.ts'
import type { Target } from '../../shared-with-plugins/client/outgoing.ts'
import { deliver } from '../sending/deliver.ts'
import { reasonOf, talkFailure } from '../sending/failure.ts'
import { AddButton } from './AddButton.tsx'
import { useWaiting, type ConversationOver } from './Conversation.tsx'
import { canBeWithout } from './dsh-field.ts'
import { SEND } from './icons.tsx'
import { withKept, type Kept } from '../../shared-with-plugins/client/kept.ts'
import { Grip, Movable } from './Movable.tsx'
import { PICTURES, addressOf, pastedPictures, pictureOf } from './picture.ts'
import { readAlong } from './read-along.ts'
import type { Setting } from '../../shared-with-plugins/client/setting.ts'
import type { FindUnderneath, Subject } from '../../shared-with-plugins/client/subject.ts'
import { TargetMenu } from './TargetMenu.tsx'
import { ARRIVED, answered, calmed, closed, early, failed, got, opened, pressed, turned } from './visit.ts'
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
  readonly field: RefObject<HTMLTextAreaElement | null>
  /** Show a conversation where dsh shows conversations. */
  readonly onOpen: (session: string) => void
  readonly conversation: (over: ConversationOver) => ReactNode
  readonly t: ChatTranslate
}

export function ChatBox({ subject, talk, kept, setting, findUnderneath, field, onOpen, conversation, t }: ChatBoxProps) {
  const { id, root, last, enclosures, invite, withoutTools, onSession } = subject
  const { place, offers, takesAllDrops, onPutAway, isInTheWay, shownByDsh } = setting
  const sessions = useSyncExternalStore(talk.sessions.subscribe, talk.sessions.getSnapshot)
  const workspaces = useSyncExternalStore(talk.workspaces.subscribe, talk.workspaces.getSnapshot)
  useSyncExternalStore(talk.chosen.subscribe, talk.chosen.getSnapshot)
  const followed = useSyncExternalStore(talk.followed.subscribe, () => talk.followed.of(id))
  const state = useSyncExternalStore(talk.sends.subscribe, () => talk.sends.of(id))
  const pictures = useSyncExternalStore(kept.pictures.subscribe, () => kept.pictures.of(id))
  const [text, setText] = useState(() => kept.typed.get(id) ?? '')
  /** Its id by the time something is done. */
  const now = useRef(id)
  now.current = id
  /** The pictures that are being read. A message waits for them. */
  const reading = useRef(Promise.resolve())
  const chooser = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLElement>(null)

  const goal = goalOf(subject, talk.chosen.targetOf(id, last), sessions, workspaces)
  const { isReady, target, session, isRunning } = goal
  const waiting = useWaiting(talk, session)
  const isWithout = useSyncExternalStore(canBeWithout.subscribe, canBeWithout.getSnapshot)
  const isSent = session !== undefined && talk.chosen.isSent(id, session)
  const [visit, step] = useState(() => setting.isOpenAtFirst && (isSent || session !== undefined && followed?.includes(session) === true) ? opened(ARRIVED) : ARRIVED)
  const { isOpen, canOpen, isFollowed, isSending, canSend, canStop, isInVain, isAtWork, news, placeholder, isSeen, isDone } = boxNow({
    goal, subject, followed, state, isSent, waiting, sessions, isWanted: visit.isWanted, text, pictures: pictures.length,
    isShownByDsh: session !== undefined && session === shownByDsh, canBeWithout: isWithout,
  })

  useEffect(() => { talk.chosen.settle(id, last) }, [id, last, talk])
  useEffect(() => { if (isAtWork && session !== undefined) talk.follow(id, session) }, [id, isAtWork, session, talk])
  useEffect(() => { if (news !== undefined) onSession?.(news) }, [news])
  useEffect(() => { step(answered) }, [waiting])
  // Of what is on its own page, dsh knows by itself.
  const read = isOpen && session !== shownByDsh ? session : undefined
  useEffect(() => read === undefined ? undefined : readAlong(talk, read), [read, talk])
  // What was sent is no longer there to write on, also when the page has shown something else meanwhile.
  useEffect(() => { if (!isSending) setText(kept.typed.get(id) ?? '') }, [id, isSending])

  const focus = (): void => { field.current?.focus() }
  const say = (text: string): void => {
    setText(text)
    kept.typed.keep(id, text)
  }
  /** Take back what is said about the last try. */
  const calm = (): void => {
    step(calmed)
    if (talk.sends.of(id)?.isGoing === false) talk.sends.put(id, undefined)
  }
  const pick = (next: Target): void => {
    // Of what the user has seen there is nothing left in a box that is put away. Another one shows a line of it, until they take that away.
    if (onPutAway !== undefined && session !== undefined && isSeen) talk.unfollow(id, session)
    talk.chosen.choose(id, last, next)
    step(turned)
    calm()
    focus()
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
  const add = (files: readonly File[]): void => {
    calm()
    const read = async (): Promise<void> => {
      try {
        const added = await Promise.all(files.map(pictureOf))
        const taken = added.filter(picture => picture !== undefined)
        kept.pictures.add(now.current, taken)
        if (taken.length < added.length) step(failed(t('box.notPicture')))
      } catch (cause: unknown) {
        step(failed(reasonOf(cause)))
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
    await deliver(talk, id, target, async (where) => {
      step(pressed(session !== undefined))
      await reading.current
      return withKept(await subject.pack(text, where), kept, where, (to) => {
        talk.chosen.sentTo(where(), last, to)
        talk.follow(where(), to)
        step(got(to, waitingIn(talk.pending.getSnapshot().get(to)) !== undefined))
      })
    }, t)
  }
  /** Leave out something that would go with the message. */
  const drop = (onDrop: () => void): void => {
    onDrop()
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
    if (!isOpen || !takesAllDrops) return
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
  }, [isOpen, takesAllDrops])

  const failure = visit.problem ?? (state?.isGoing === false ? state.failure : undefined)
  return (
    <Movable box={box} place={place} findUnderneath={findUnderneath} hasFade={setting.hasFade}>
      <section
        ref={box}
        className="quick-chat-box"
        aria-label={t('box.label')}
        data-open={isOpen || undefined}
        onDragEnter={keepFiles}
        onDragLeave={keepFiles}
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
        onKeyDown={putAway && ((event) => {
          const { key, target, currentTarget, nativeEvent, keyCode } = event
          // A menu of the box is elsewhere on the page. That, and what dsh asks in a conversation, may have used the key.
          if (key !== 'Escape' || event.defaultPrevented || nativeEvent.isComposing || keyCode === 229 || !(target instanceof Node) || !currentTarget.contains(target)) return
          event.preventDefault()
          event.stopPropagation()
          putAway()
        })}
      >
        {isOpen && session !== undefined && (
          <header>
            <TargetMenu talk={talk} root={root} target={target} shownByDsh={setting.shownByDsh} disabled={isSending} onPick={pick} t={t} />
            <button type="button" className="quick-chat-icon" title={t('chat.open')} aria-label={t('chat.open')} onClick={() => { onOpen(session) }}><IconRightUpOutlineRegular size={16} /></button>
            <PutAway label={t(putAway === undefined ? 'box.close' : 'box.putAway')} onPress={putAway ?? close} />
          </header>
        )}
        {(isOpen || isFollowed) && session !== undefined && conversation({ over: id, session, isOpen, latest: visit.latest?.to === session ? visit.latest : undefined, setting, onOpen: canOpen ? open : undefined, onPage: () => { onOpen(session) }, onDismiss: () => { dismiss(session) } })}
        {failure !== undefined && <p role="alert">{failure}</p>}
        {visit.isEarly && waiting !== undefined && <p role="status">{t('box.tooEarly')}</p>}
        {isInVain && withoutTools !== undefined && (
          <p role="status">
            {withoutTools}{' '}
            <button type="button" className="quick-chat-action" onClick={() => { pick({ workspace: workspaceFor(root, sessions, workspaces) }) }}>{t('send.useNew')}</button>
          </p>
        )}
        {(enclosures.length > 0 || pictures.length > 0) && (
          <ul aria-label={t('box.enclosed')}>
            {enclosures.map(({ id, icon, label, spot, title, dropLabel, onPress, onDrop }) => (
              <Chip key={id} icon={icon} label={label} spot={spot} title={title} drop={dropLabel ?? t('box.drop')} onPress={onPress} onDrop={() => { drop(onDrop) }} />
            ))}
            {pictures.map(picture => (
              <Chip key={picture.id} icon={<img src={addressOf(picture)} alt="" />} label={picture.name} drop={t('box.drop')} onDrop={() => { drop(() => { kept.pictures.takeOut(id, [picture]) }) }} />
            ))}
          </ul>
        )}
        <div className="quick-chat-row">
          <AddButton
            offers={offers}
            onPick={(offer) => {
              offer.onPick()
              calm()
              focus()
            }}
            onPictures={() => { chooser.current?.click() }}
            t={t}
          />
          <textarea
            ref={field}
            rows={1}
            value={text}
            readOnly={isSending}
            aria-label={t('box.label')}
            placeholder={placeholder === undefined ? invite : t(placeholder)}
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
              if (event.key === 'Escape' && isOpen && putAway === undefined) {
                event.preventDefault()
                event.stopPropagation()
                close()
              } else if (event.key === 'Enter' && !event.shiftKey && !event.altKey) {
                event.preventDefault()
                void send()
              }
            }}
          />
          {!isOpen && isReady && <TargetMenu talk={talk} root={root} target={target} shownByDsh={setting.shownByDsh} disabled={isSending} onPick={pick} t={t} />}
          {!isOpen && !isFollowed && canOpen && <button type="button" className="quick-chat-icon" title={t('box.open')} aria-label={t('box.open')} onClick={open}><IconChevronUpOutlineRegular size={16} /></button>}
          {!isOpen && putAway !== undefined && <PutAway label={t('box.putAway')} onPress={putAway} />}
          {(!canStop || canSend) && (
            <button key="send" type="button" className="quick-chat-go" title={t(isSending ? 'send.going' : 'box.send')} aria-label={t(isSending ? 'send.going' : 'box.send')} disabled={!canSend} onClick={() => { void send(); focus() }}>
              {isSending ? <i className="quick-chat-busy" /> : SEND}
            </button>
          )}
          {/* The second press of a double click is still for what was there before it. */}
          {canStop && <button key="stop" type="button" className="quick-chat-go" data-stop="" title={t('box.stop')} aria-label={t('box.stop')} onClick={({ detail }) => { if (detail < 2) void stop(session!) }}><IconStopFillRegular size={14} /></button>}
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
        <Grip box={box} place={place} findUnderneath={findUnderneath} t={t} />
      </section>
    </Movable>
  )
}

/** Files over the box have left the page around it. dsh counts them in and out there, and says all over the page that it takes them. */
function keepFiles(event: ReactDragEvent): void {
  if (!event.dataTransfer.types.includes('Files')) return
  event.preventDefault()
  event.stopPropagation()
}

function PutAway({ label, onPress }: { label: string; onPress: () => void }) {
  return <button type="button" className="quick-chat-icon" title={label} aria-label={label} onClick={onPress}><IconChevronDownOutlineRegular size={16} /></button>
}

/** Something that goes with the message. */
function Chip({ icon, label, spot, title = label, drop, onPress, onDrop }: {
  icon: ReactNode; label: string; spot?: string | undefined; title?: string | undefined; drop: string; onPress?: (() => void) | undefined; onDrop: () => void
}) {
  return (
    <li>
      <button type="button" title={title} disabled={onPress === undefined} onClick={onPress}>{icon}<span>{label}</span>{spot !== undefined && <b>{spot}</b>}</button>
      <button type="button" title={drop} aria-label={`${drop}: ${[label, spot].filter(Boolean).join(' ')}`} onClick={onDrop}><IconCloseOutlineRegular size={12} /></button>
    </li>
  )
}
