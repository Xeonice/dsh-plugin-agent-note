/** Works out from what is known of a conversation, and of what the box is over, how the box is right now. */
import { isThere, isWithoutTools, targetFor, type SendState, type Talk, type Waiting } from '../sending/conversations.ts'
import type { Target } from '../../shared-with-plugins/client/outgoing.ts'
import type { Subject } from '../../shared-with-plugins/client/subject.ts'
import type { ChatKey } from './words.ts'

/** Where a message would go. */
export interface Goal {
  /** Whether dsh has said by now which conversations there are. */
  readonly isReady: boolean
  readonly target: Target
  /** Undefined for a new one. */
  readonly session: string | undefined
  readonly isRunning: boolean
}

type Sessions = ReturnType<Talk['sessions']['getSnapshot']>
type Workspaces = ReturnType<Talk['workspaces']['getSnapshot']>

/** @param chosen - what the user has chosen, if it is still for this. */
export function goalOf({ root, last, askers }: Pick<Subject, 'root' | 'last' | 'askers'>, chosen: Target | undefined, sessions: Sessions, workspaces: Workspaces): Goal {
  const isReady = sessions.phase === 'ready' && workspaces.phase === 'ready'
  const target = chosen !== undefined && isThere(chosen, sessions, workspaces) ? chosen : targetFor(aboutIt(last, askers), root, sessions, workspaces)
  const session = isReady && 'session' in target ? target.session : undefined
  return { isReady, target, session, isRunning: sessions.ids.some(id => id === session && sessions.byId[id]?.running === true) }
}

const aboutIt = (last: string | undefined, askers: readonly string[]): readonly string[] => last === undefined ? askers : [last, ...askers]

export interface Now {
  /** All of the conversation shows. */
  readonly isOpen: boolean
  /** All of it can show here. */
  readonly canOpen: boolean
  /** What the agent is doing, or has answered, shows. */
  readonly isFollowed: boolean
  readonly isSending: boolean
  readonly canSend: boolean
  /** The button stops the agent. */
  readonly canStop: boolean
  /** The agent could do nothing with it. */
  readonly isInVain: boolean
  /** The conversation is at work on this by itself, and the box is to show that from now on. */
  readonly isAtWork: boolean
  /** Whoever the box is over does not know yet that this conversation is about it. */
  readonly news: string | undefined
  readonly placeholder: ChatKey | undefined
  /** The agent has come to rest, and the user has seen what came of it. */
  readonly isSeen: boolean
  /** And they have not begun to say more. What they say after they have put the box away is something else then. */
  readonly isDone: boolean
}

export function boxNow({ goal: { isReady, session, isRunning }, subject: { last, askers, enclosures, onSession }, followed, state, isSent, waiting, sessions, isWanted, isShownByDsh, canBeWithout, text, pictures }: {
  readonly goal: Goal
  readonly subject: Pick<Subject, 'last' | 'askers' | 'enclosures' | 'onSession'>
  readonly followed: readonly string[] | undefined
  readonly state: SendState | undefined
  /** Whether that conversation was sent something about it, and not only chosen. */
  readonly isSent: boolean
  readonly waiting: Waiting | undefined
  readonly sessions: Sessions
  /** The user wants to see all of the conversation. */
  readonly isWanted: boolean
  /** dsh shows it at the same time. */
  readonly isShownByDsh: boolean
  /** Whether it can be shown without dsh's message field, which there is only one of for a conversation. */
  readonly canBeWithout: boolean
  readonly text: string
  /** How many there are. */
  readonly pictures: number
}): Now {
  const canOpen = session !== undefined && (!isShownByDsh || canBeWithout)
  const isOpen = isWanted && canOpen
  const isFollowed = session !== undefined && (followed?.includes(session) === true || isWanted && !canOpen)
  /** What it is at work on is shown here. Another conversation the user has chosen may be busy with something else. */
  const isBusy = isRunning && (isFollowed || isOpen)
  const isSending = state?.isGoing === true
  const isSaid = text.trim() !== '' || pictures > 0
  const isEnough = enclosures.some(enclosure => enclosure.isEnough)
  const canSend = isReady && !isSending && (isSaid || isEnough)
  const isSeen = (isOpen || session !== undefined && isShownByDsh) && !isRunning && !isSending && waiting === undefined
  return {
    isOpen, canOpen, isFollowed, isSending, canSend,
    // What goes along by itself is no reason to leave out how to stop the agent. What the user adds is.
    canStop: isBusy && !isSending && !isSaid,
    // Before the user has something to say, it is no matter to whom.
    isInVain: (canSend || enclosures.length > 0) && !isSending && isWithoutTools(session, sessions),
    // Another one that is only chosen has nothing to do with this before it is sent something. While it is being sent something, that decides how it is shown.
    isAtWork: isRunning && !isSending && session !== undefined && aboutIt(last, askers).includes(session),
    news: onSession !== undefined && !isSending && session !== undefined && session !== last && isSent ? session : undefined,
    placeholder: waiting !== undefined ? 'box.answerFirst' : isEnough ? 'box.optional' : isBusy ? 'box.more' : session !== undefined ? 'box.goOn' : undefined,
    isSeen,
    isDone: isSeen && !isSaid,
  }
}
