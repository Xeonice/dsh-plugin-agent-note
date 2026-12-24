/** Conversations as notes need them: which ones there are, sending to one, and asking in one that is on the page. */
import type { Context } from '@deepseek-ai/cordis'
import type { ISession, ISessions, SessionListState, SessionReference, SessionSummary } from '@deepseek-ai/dsh-api-session-controller/client'
import type { WorkspaceId, WorkspaceSnapshot } from '@deepseek-ai/dsh-api-workspace-controller/client'
import { DEFAULT_WORKSPACE_DIRECTORY } from '@deepseek-ai/dsh-api-workspace-controller/default-workspace'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import { Store } from './library.ts'
import { ByNote, type PlaceOf } from './begun.ts'
import { isUnsent, isWithAgent, type Thread } from '../shared.ts'
import { mentionOf, questionAbout, type Asked } from './message.ts'
import type { Picture } from './picture.ts'

declare module '@deepseek-ai/dsh-api-session-controller/client' {
  interface SessionReferenceSourceMap {
    /** The conversation over a note, and one that is being sent something. */
    agentNote: unknown
  }
}

type SessionId = SessionReference['sessionId']
type RequestId = NonNullable<Parameters<ISession['prompt']>[3]>
/** The Host half of dsh has something else by the name of `sessions`, and its type is the one that `Context` has here. */
export type Services = Pick<Context, 'workspaces' | 'uiWorkspace' | 'uiSession' | 'conversation'> & { readonly sessions: ISessions }

const SOURCE = 'agentNote'
/** The way of working that keeps the tools for notes from no model that is given dsh's tools: dsh's standard one. */
const WITH_TOOLS = 'standard'
/** In this one an agent calls tools from programs it writes, */
const IN_PROGRAMS = 'ptc'
/** and models that come through this do not get what runs programs. */
const WITHOUT_PROGRAMS = 'antigravity'
/** Where a message goes: a conversation there is, or a new one in a workspace. */
export type Target = { readonly session: string } | { readonly workspace: string | undefined }

export interface Conversation {
  readonly id: string
  readonly title: string
  readonly running: boolean
}

/** What a conversation is about. */
export interface About {
  /** Absolute path of the note. */
  readonly path: string
  readonly title: string
}

/** Why a conversation cannot be used, in a way the user can do something about. */
export type TalkReason = 'missing' | 'archived' | 'closed' | 'noWorkspace' | 'blind' | 'pictures' | 'unnoted'

export class TalkError extends Error {
  readonly reason: TalkReason

  constructor(reason: TalkReason) {
    super(`the conversation cannot be used: ${reason}`)
    this.reason = reason
  }
}

/** Why dsh has not taken a message. Of pictures it says so in a code. */
function refusal(error: { readonly code: string; readonly message: string; readonly details: unknown }): Error {
  if (error.code !== 'session/attachment-invalid') return new Error(error.message)
  return new TalkError((error.details as { reason?: string }).reason === 'MODEL_DOES_NOT_SUPPORT_IMAGES' ? 'blind' : 'pictures')
}

/** The user's conversations with something in them, those of the workspace first, and the latest first. */
export function conversationsOf(sessions: SessionListState, workspaces: WorkspaceSnapshot, root?: string): Conversation[] {
  const near = new Set<string>(workspaces.items.find(({ path }) => path === root)?.sessionIds)
  return sessions.ids.flatMap(id => sessions.byId[id] ?? [])
    .filter(session => isChoice(session, workspaces))
    .sort((a, b) => Number(near.has(b.id)) - Number(near.has(a.id)) || b.updatedAt - a.updatedAt)
    .map(({ id, displayTitle, running }) => ({ id, title: displayTitle, running }))
}

const isChoice = (session: SessionSummary, workspaces: WorkspaceSnapshot): boolean => !session.blank && canGoOn(session, workspaces)

function canGoOn({ id, origin }: SessionSummary, { archivedSessionIds }: WorkspaceSnapshot): boolean {
  return origin !== 'subagent' && origin !== 'side' && !archivedSessionIds.includes(id)
}

/** Root of the workspace whose agents keep the note; undefined for the user's own. */
export function rootOf(path: string): string | undefined {
  return /^(.*)[\\/]\.dsh[\\/]notes[\\/][^\\/]+$/.exec(path)?.[1]
}

/** Whether a conversation can go on. `missing` when it is gone, or was never there. */
export function stateOf(session: string, sessions: SessionListState, workspaces: WorkspaceSnapshot): 'there' | 'missing' | 'archived' {
  if (sessions.byId[session as SessionId] === undefined) return 'missing'
  return workspaces.archivedSessionIds.includes(session as SessionId) ? 'archived' : 'there'
}

/**
 * The workspace a new conversation starts in: that of the note, where an agent keeps it, or the one with the latest
 * conversation, as elsewhere in dsh. Undefined when there is none.
 */
export function workspaceFor(root: string | undefined, sessions: SessionListState, { items }: WorkspaceSnapshot): string | undefined {
  const latest = (ids: readonly SessionId[]): number => Math.max(-1, ...ids.map((id) => {
    const session = sessions.byId[id]
    return session === undefined || session.blank ? -1 : session.updatedAt
  }))
  const own = items.find(({ path }) => path === root)
  const [recent] = items.map(item => ({ item, at: latest(item.sessionIds) })).filter(({ at }) => at >= 0).sort((a, b) => b.at - a.at)
  return (own ?? recent?.item ?? items.find(({ title }) => title === DEFAULT_WORKSPACE_DIRECTORY) ?? items[0])?.workspaceId
}

/** Whether a message can go where the user has chosen: the conversation can go on, and the workspace for a new one is still there. */
export function isThere(target: Target, sessions: SessionListState, workspaces: WorkspaceSnapshot): boolean {
  return 'session' in target ? stateOf(target.session, sessions, workspaces) === 'there'
    : target.workspace === undefined || workspaces.items.some(({ workspaceId }) => workspaceId === target.workspace)
}

/**
 * Whether the agent of a conversation gets no tools for notes because its model comes through something that does not
 * pass on what runs programs. It can neither answer comments then, nor change a note in a way that shows. False as well
 * when that is not known.
 * @param standing - the model for conversations in which none was used or chosen yet, as far as that is known.
 */
export function isWithoutTools(session: string | undefined, { byId }: SessionListState, standing?: Provided | null): boolean {
  const { agentPreset, modelSelection } = projected(byId[session as SessionId])
  const model = modelSelection && (modelSelection.next ?? modelSelection.lastUsed ?? standing)
  return agentPreset === IN_PROGRAMS && model?.provider === WITHOUT_PROGRAMS
}

/** What parts of dsh that this plugin does not need, and which may be missing, say of a conversation. */
const projected = (session: SessionSummary | undefined) => (session?.projectionValues ?? {}) as {
  readonly agentPreset?: string | null
  readonly modelSelection?: { readonly next?: Provided | null; readonly lastUsed?: Provided | null }
}

/** A model, by what it comes through. */
export interface Provided { readonly provider: string }

/** What dsh has for the user to choose models with. It says which one a conversation goes on with, chosen or not. */
export interface Models {
  directoryFor(session: string): { readonly store: Source<{ readonly current: Provided | null }> }
}

/** The conversations that wait beside a note for what the user says: first those the user has answered but not sent it to, then the latest. */
export function askersOf(threads: readonly Thread[]): string[] {
  const asked = threads.filter(thread => thread.messages[0]!.by === 'agent' || isUnsent(thread))
    .sort((a, b) => Number(isUnsent(b)) - Number(isUnsent(a)) || b.messages.at(-1)!.at - a.messages.at(-1)!.at)
  return [...new Set(asked.flatMap(({ sent }) => sent?.session ?? []))]
}

/** The threads whose conversation has got what the user said, and has come to rest without an answer to it. */
export function ignoredIn(threads: readonly Thread[], sessions: SessionListState): string[] {
  return threads.filter(thread => isWithAgent(thread) && !isStillOn(thread.sent?.session as SessionId, sessions)).map(({ id }) => id)
}

/** Whether something may still come of what a conversation was sent. */
function isStillOn(session: SessionId, { byId, projectionsBySession }: SessionListState): boolean {
  const { subagentCatalog, inbox } = projectionsBySession[session]?.values ?? {}
  return byId[session]?.running === true
    // It goes on once those are done that it has given the work to.
    || subagentCatalog?.some(({ id }) => byId[id]?.running === true) === true
    || inbox?.['next-step'].some(isFromUser) === true
}

/** Of what waits in a conversation: the user has added it while the agent was at work. It goes along with their next message. */
export const isFromUser = (message: unknown): boolean => (message as { readonly source?: { readonly kind?: unknown } } | null)?.source?.kind === 'user'

/**
 * Where a message goes when the user has not said.
 * @param about - the conversations that are about the note, the one that is most of all first. It is the first of them that still can go on.
 */
export function targetFor(about: readonly string[], root: string | undefined, sessions: SessionListState, workspaces: WorkspaceSnapshot): Target {
  // The list calls one empty for a moment after its first message.
  const session = about.find((id) => {
    const session = sessions.byId[id as SessionId]
    return session !== undefined && canGoOn(session, workspaces)
  })
  return session !== undefined ? { session } : { workspace: workspaceFor(root, sessions, workspaces) }
}

/** Where the user wants messages about notes to go, until their notes know about it. */
class Chosen extends ByNote<{ readonly target: Target; readonly insteadOf?: string | undefined; readonly isSent?: boolean }> {
  /**
   * @param path - of the note.
   * @param last - the conversation that was about it last. One that got to be that since the choice was made is what the user wants now.
   */
  targetOf(path: string, last: string | undefined): Target | undefined {
    const chosen = this.of(path)
    return chosen !== undefined && chosen.insteadOf === last ? chosen.target : undefined
  }

  choose(path: string, last: string | undefined, target: Target): void {
    this.put(path, 'session' in target && target.session === last ? undefined : { target, insteadOf: last })
  }

  /** A conversation was sent something about the note, so the note is to know about it. */
  sentTo(path: string, last: string | undefined, session: string): void {
    this.put(path, session === last ? undefined : { target: { session }, insteadOf: last, isSent: true })
  }

  /** Whether a conversation was not only chosen, but has got something about the note as well. */
  isSent(path: string, session: string): boolean {
    const chosen = this.of(path)
    return chosen?.isSent === true && 'session' in chosen.target && chosen.target.session === session
  }

  /** Forget a choice that another conversation has come after, also in case the one before is back later. */
  settle(path: string, last: string | undefined): void {
    const chosen = this.of(path)
    if (chosen !== undefined && chosen.insteadOf !== last) this.put(path, undefined)
  }
}

/** The note a message on its way is about. Its path changes when it goes elsewhere meanwhile. */
export interface Sending { readonly path: string }

/** How far the sending of a message is. `failure` says why the last try did not get there. */
export type SendState = { readonly isGoing: true } | { readonly isGoing: false; readonly failure: string }

/** What an agent waits for: an answer the user can give over the note, or one to what only the page of the conversation shows. */
export type Waiting = 'here' | 'there'

/** What dsh has for the user to answer, as far as it matters here. */
interface Pending {
  readonly kind: string
  /** Answers that were given long ago, which the user looks at again. */
  readonly review?: unknown
  /** `continued` once the agent has gone on without an answer. */
  readonly getSnapshot?: () => { readonly state?: string }
  readonly subscribe?: (listener: () => void) => () => void
}

/** @returns undefined when the agent does not wait for the user. */
export function waitingIn(pending: Pending | undefined): Waiting | undefined {
  if (pending === undefined || pending.review !== undefined || pending.getSnapshot?.().state === 'continued') return undefined
  return pending.kind === 'plan-review' ? 'there' : 'here'
}

/** What React subscribes to. */
type Source<T> = Pick<Store<T>, 'getSnapshot' | 'subscribe'>

/** Wait until something is so. */
function until<T>(source: Source<T>, isSo: (value: T) => boolean): Promise<void> {
  return new Promise((resolve) => {
    let stop: (() => void) | undefined
    const look = (): void => {
      if (!isSo(source.getSnapshot())) return
      stop?.()
      resolve()
    }
    stop = source.subscribe(look)
    look()
  })
}

/** Stores of dsh need their `this`, which React does not keep. */
const sourceOf = <T>(store: Source<T>): Source<T> => ({ getSnapshot: () => store.getSnapshot(), subscribe: listener => store.subscribe(listener) })

/** What goes to a conversation. */
export interface Outbound {
  readonly text: string
  /** What tells it from another message, if not all of its text does: some of that may be new when the user sends the same again. */
  readonly same?: string
  readonly pictures?: readonly Picture[]
  /** Title for the conversation if it is a new one. dsh would make one of the first words, which are a path. */
  readonly name: string
}

/** A message nobody has answered for. dsh may have taken it all the same, and takes the same request only once. */
interface Attempt {
  readonly message: string
  /** Where the user wanted it to go. */
  readonly to: string
  readonly session: SessionId
  /** Set for a conversation that was started for it, and in which way of working that was asked for. */
  readonly preset?: string | undefined
  readonly request: RequestId
}

/** `crypto.randomUUID` is not there on a page that comes over plain HTTP. */
const requestId = (): RequestId => Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('') as RequestId

export class Talk {
  readonly chosen = new Chosen('agent-notes.chosen')
  /** The conversations that are at work for a note, or were and have said something the user has not put away yet. */
  readonly followed = new ByNote<readonly string[]>('agent-notes.followed')
  /** What is being sent. The page may show another note meanwhile, and come back before it is done. */
  readonly sends = new ByNote<SendState>()
  readonly sessions: Source<SessionListState>
  readonly workspaces: Source<WorkspaceSnapshot>
  /** The conversations in which an agent waits for the user: to allow something, or to answer. */
  readonly pending: Source<ReadonlyMap<string, Pending>>
  /** Set while this dsh has them. */
  models: Models | undefined
  readonly #ctx: Services
  readonly #underway = new Set<{ path: string }>()
  /** The last message that has failed. */
  #failed: Attempt | undefined

  constructor(ctx: Services) {
    this.#ctx = ctx
    this.sessions = sourceOf(ctx.sessions.list)
    this.workspaces = sourceOf(ctx.workspaces.list)
    this.pending = sourceOf(ctx.uiSession.pendingInteractions)
  }

  follow(path: string, session: string): void {
    const followed = this.followed.of(path) ?? []
    if (!followed.includes(session)) this.followed.put(path, [...followed, session])
  }

  unfollow(path: string, session: string): void {
    const left = this.followed.of(path)?.filter(followed => followed !== session)
    this.followed.put(path, left?.length === 0 ? undefined : left)
  }

  /** Whether something about a note was sent, and the user still waits for it to get there or for what comes of it. */
  isAbout(path: string): boolean {
    return this.sends.of(path) !== undefined || this.followed.of(path) !== undefined
  }

  /**
   * A message about a note is on its way from here on, until it is said to be done.
   * @returns undefined while there is another one.
   */
  begin(path: string): Sending | undefined {
    // Asked right now: a second press comes before the first one is drawn.
    if (this.sends.of(path)?.isGoing === true) return undefined
    const sending = { path }
    this.#underway.add(sending)
    this.sends.put(path, { isGoing: true })
    return sending
  }

  /** @param failure - why it did not get there, in words. */
  finish(sending: Sending, failure?: string): void {
    this.#underway.delete(sending)
    this.sends.put(sending.path, failure === undefined ? undefined : { isGoing: false, failure })
  }

  /** Take along what is known for notes that are elsewhere now. */
  move(placeOf: PlaceOf): void {
    for (const store of [this.chosen, this.followed, this.sends]) store.move(placeOf)
    for (const sending of this.#underway) sending.path = placeOf(sending.path)
  }

  /** Forget what is known for a note that is gone for good. */
  drop(path: string): void {
    for (const store of [this.chosen, this.followed, this.sends]) store.put(path, undefined)
  }

  /**
   * Send a message without showing the conversation.
   * @returns the conversation that has got it.
   */
  async send(target: Target, { text, same = text, pictures = [], name }: Outbound): Promise<string> {
    await this.#ready()
    const [to, message] = [JSON.stringify(target), JSON.stringify([target, same, pictures.map(({ id }) => id)])]
    const again = this.#failed?.message === message && this.#isThere(this.#failed.session) && this.#isAsMade(this.#failed) ? this.#failed : undefined
    // A new one for sure. dsh would take one that is empty, in which the user may have begun to write.
    const { session, preset } = again ?? ('session' in target ? { session: target.session as SessionId, preset: undefined } : await this.#create(await this.#workspace(target.workspace)))
    const request = again?.request ?? requestId()
    try {
      await this.#using(session, async (face) => {
        const { openState, running } = face.getSnapshot()
        if (openState !== 'open') throw new TalkError('closed')
        // In the queue it would wait until the agent is done, and could be edited without its comments knowing.
        const answer = await face.prompt([
          ...pictures.map(({ name, mediaType, data }) => ({ type: 'image' as const, name, mediaType, data })),
          { type: 'text', text },
        ], running ? 'steer' : 'queue', undefined, request)
        if (!answer.ok) throw refusal(answer.error)
        if (!('session' in target)) await face.rename(name).catch(() => {})
      })
    } catch (cause: unknown) {
      this.#failed = { message, to, session, preset, request }
      throw cause
    }
    // The user has gone on. If they say later what did not get there, they want to say it once more.
    if (this.#failed?.to === to || this.#failed?.session === session) this.#failed = undefined
    return session
  }

  /** Whatever the user works in otherwise, what is about a note needs the tools for notes. */
  async #create(workspaceId: WorkspaceId): Promise<Pick<Attempt, 'session' | 'preset'>> {
    try {
      return { session: await this.#ctx.sessions.create({ workspaceId, agentPreset: WITH_TOOLS }), preset: WITH_TOOLS }
    } catch (cause: unknown) {
      // This dsh has it no longer, or in a state it cannot use. The one that is the default here is better than none.
      if ((cause as { rpcError?: { code?: string } } | null)?.rpcError?.code?.startsWith('agent-preset/') !== true) throw cause
      return { session: await this.#ctx.sessions.create({ workspaceId }) }
    }
  }

  /** Whether a conversation still has the way of working it was started in. dsh takes one that is empty for the next one the user starts, in theirs. */
  #isAsMade({ session, preset }: Attempt): boolean {
    // The list may not say it yet.
    const now = projected(this.sessions.getSnapshot().byId[session]).agentPreset ?? preset
    return preset === undefined || now === preset
  }

  /** What dsh would have a conversation go on with, chosen or not. Undefined when that is not known, as for one that is not on the page. */
  choiceOf(session: string): Source<{ readonly current: Provided | null }> | undefined {
    const isHere = this.#ctx.sessions.binding(session as SessionId) !== undefined
    const choice = isHere ? this.models?.directoryFor(session).store : undefined
    return choice && sourceOf(choice)
  }

  #isThere(session: SessionId): boolean {
    return stateOf(session, this.sessions.getSnapshot(), this.workspaces.getSnapshot()) === 'there'
  }

  /** Have the agent stop what it is doing. What it has done stays. */
  async stop(session: string): Promise<void> {
    await this.#using(session as SessionId, async (face) => {
      const answer = await face.cancel()
      if (!answer.ok) throw new Error(answer.error.message)
    })
  }

  async #using(session: SessionId, run: (face: Awaited<SessionReference['ready']>['session']) => Promise<void>): Promise<void> {
    const state = stateOf(session, this.sessions.getSnapshot(), this.workspaces.getSnapshot())
    // An archived one would take the message, and nobody would see the answer.
    if (state !== 'there') throw new TalkError(state)
    await this.#ctx.sessions.using(session, { source: SOURCE }, async (reference) => {
      const face = (await reference.ready).session
      if (face.getSnapshot().removed) throw new TalkError('missing')
      await run(face)
    })
  }

  /** Show a conversation where dsh shows conversations. That would show nothing at all for one that cannot be shown. */
  async open(session: string): Promise<void> {
    await this.#ready()
    const state = stateOf(session, this.sessions.getSnapshot(), this.workspaces.getSnapshot())
    if (state !== 'there') throw new TalkError(state)
    this.#ctx.uiWorkspace.openSession(session as SessionId)
  }

  /** Keep a conversation on the page until it is let go. Throws when there is no such conversation. */
  hold(session: string): SessionReference {
    return this.#ctx.sessions.retain(session as SessionId, { source: SOURCE, facets: { conversation: true } })
  }

  /** Name the note in the message field of a conversation that is on the page, unless it is named there already. */
  offer(session: string, { path, title }: About): void {
    const input = this.#input(session)
    const mention = mentionOf(path)
    const { draft } = input.state.getSnapshot()
    if (draft.includes(mention)) return
    input.addReferences([{ source: 'reference', ref: mention, label: title, appearance: 'file', clipboardText: mention }])
  }

  /** Put a passage into the message field of a conversation that is on the page, for the user to say something to it. */
  quote(session: string, asked: Asked): void {
    this.#input(session).insertQuote(questionAbout(asked))
  }

  /** Let the user go on writing in a conversation that is on the page. */
  focus(session: string): void {
    this.#input(session).focus()
  }

  #input(session: string): ReturnType<Services['conversation']['input']['for']> {
    const binding = this.#ctx.sessions.binding(session as SessionId)
    if (binding === undefined) throw new TalkError('closed')
    return this.#ctx.conversation.input.for(binding.ctx)
  }

  /** The workspace if it is still there, or the one a new conversation would start in without it. */
  async #workspace(wanted: string | undefined): Promise<WorkspaceId> {
    const workspaces = this.workspaces.getSnapshot()
    const named = (id: string | undefined): typeof workspaces.items[number] | undefined => workspaces.items.find(({ workspaceId }) => workspaceId === id)
    const workspace = named(wanted) ?? named(workspaceFor(undefined, this.sessions.getSnapshot(), workspaces)) ?? await this.#ctx.workspaces.initializeDefault()
    if (workspace === undefined) throw new TalkError('noWorkspace')
    return workspace.workspaceId
  }

  /** Right after the page has loaded, dsh knows of no conversation yet. */
  async #ready(): Promise<void> {
    await Promise.all([this.sessions, this.workspaces].map(source => until<{ readonly phase: string }>(source, ({ phase }) => phase === 'ready')))
  }
}

/** Set while this dsh has conversations. */
export class TalkSource extends Store<Talk | undefined> {
  constructor() { super(undefined) }

  override set(talk: Talk | undefined): void { super.set(talk) }
}
