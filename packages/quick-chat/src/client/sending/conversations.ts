/** Conversations as whoever sends to one needs them: which ones there are, sending to one, and asking in one that is on the page. */
import type { Context } from '@deepseek-ai/cordis'
import type { ISession, ISessions, SessionListState, SessionReference, SessionSummary } from '@deepseek-ai/dsh-api-session-controller/client'
import type { WorkspaceId, WorkspaceSnapshot } from '@deepseek-ai/dsh-api-workspace-controller/client'
import { DEFAULT_WORKSPACE_DIRECTORY } from '@deepseek-ai/dsh-api-workspace-controller/default-workspace'
import type { ArbitrateKey, ArbitrateOutcome, ConversationController, PickOutcome } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import { Store } from '../../../../md-comments/src/shared-with-plugins/client/store.ts'
import { isText, partsOf, textFrom } from '../../../../md-comments/src/shared-with-plugins/client/stored.ts'
import { BySubject, type PlaceOf } from '../../shared-with-plugins/client/by-subject.ts'
import type { AddedFile, Outbound, Picture, Target } from '../../shared-with-plugins/client/outgoing.ts'
import { KEYS } from '../browser-keys.ts'
import { Blanks } from './blanks.ts'
import { DshInput } from './dsh-input.ts'
import { Seats } from './seats.ts'
import { hasBegunIn } from './dsh-drafts.ts'

declare module '@deepseek-ai/dsh-api-session-controller/client' {
  interface SessionReferenceSourceMap {
    /** The conversation in the box, and one that is being sent something. */
    quickChat: unknown
  }
}

type SessionId = SessionReference['sessionId']
type RequestId = NonNullable<Parameters<ISession['prompt']>[3]>
type ReceiptId = Extract<Parameters<ISession['prompt']>[0][number], { readonly type: 'file' }>['receiptId']
/** The Host half of dsh has something else by the name of `sessions`, and its type is the one that `Context` has here. */
export type Services = Pick<Context, 'workspaces' | 'uiWorkspace' | 'uiSession' | 'conversation'> & { readonly sessions: ISessions }

const SOURCE = 'quickChat'
/** The way of working that keeps the tools of plugins from no model that is given dsh's tools: dsh's standard one. */
const WITH_TOOLS = 'standard'
/** In this one an agent calls tools from programs it writes, */
const IN_PROGRAMS = 'ptc'
/** and models that come through this do not get what runs programs. */
const WITHOUT_PROGRAMS = 'antigravity'
export interface Conversation {
  readonly id: string
  readonly title: string
  readonly running: boolean
}

/** Why a conversation cannot be used, in a way the user can do something about. */
export type TalkReason = 'missing' | 'archived' | 'closed' | 'noWorkspace' | 'blind' | 'pictures' | 'files'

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

const isBlind = (cause: Error): boolean => cause instanceof TalkError && cause.reason === 'blind'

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

/** Whether a conversation can go on. `missing` when it is gone, or was never there. */
export function stateOf(session: string, sessions: SessionListState, workspaces: WorkspaceSnapshot): 'there' | 'missing' | 'archived' {
  if (sessions.byId[session as SessionId] === undefined) return 'missing'
  return workspaces.archivedSessionIds.includes(session as SessionId) ? 'archived' : 'there'
}

/**
 * The workspace a new conversation starts in: the one with this root, or the one with the latest conversation, as elsewhere
 * in dsh. Undefined when there is none.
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
 * Whether the agent of a conversation gets no tools of plugins because its model comes through something that does not
 * pass on what runs programs. False as well when that is not known.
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

/** What brings `@` and `/` to the message fields of dsh. There is one of these for each conversation on the page. */
export interface InputTriggers {
  arbitrate(key: ArbitrateKey, isComposing: boolean): ArbitrateOutcome
  serializeReference(source: string, ref: string, signal: AbortSignal): Promise<string>
  adjudicate(line: string, signal: AbortSignal, envelope: { readonly attachments: number }): Promise<PickOutcome>
}

/** What takes files of the user's for a message. A conversation has them from then on, and is told which by a receipt. */
export interface Uploads {
  upload(session: string, file: Blob, name: string): Promise<{ readonly ok: true; readonly value: { readonly receiptId: ReceiptId } } | { readonly ok: false; readonly error: { readonly message: string } }>
}

/** What dsh has as unread in its list of conversations. It goes by what the user has seen on its own page. */
export interface Unread extends Source<ReadonlyMap<string, { readonly completionUnread: boolean }>> {
  mark(session: string, isUnread: boolean): Promise<void>
}

/**
 * Where a message goes when the user has not said.
 * @param about - the conversations that are about the same thing, the one that is most of all first. It is the first of them that still can go on.
 */
export function targetFor(about: readonly string[], root: string | undefined, sessions: SessionListState, workspaces: WorkspaceSnapshot): Target {
  // The list calls one empty for a moment after its first message.
  const session = about.find((id) => {
    const session = sessions.byId[id as SessionId]
    return session !== undefined && canGoOn(session, workspaces)
  })
  return session !== undefined ? { session } : { workspace: workspaceFor(root, sessions, workspaces) }
}

interface Choice {
  readonly target: Target
  readonly insteadOf?: string | undefined
  readonly isSent?: boolean
}

function choiceFrom(value: unknown): Choice | undefined {
  const { target, insteadOf, isSent } = partsOf(value)
  const { session, workspace } = partsOf(target)
  if (typeof target !== 'object' || target === null) return undefined
  return { target: isText(session) ? { session } : { workspace: textFrom(workspace) }, insteadOf: textFrom(insteadOf), ...isSent === true ? { isSent } : {} }
}

/** Where the user wants messages about something to go, until that knows about it itself. */
class Chosen extends BySubject<Choice> {
  /**
   * @param id - of what it is about.
   * @param last - the conversation that was about it last. One that got to be that since the choice was made is what the user wants now.
   */
  targetOf(id: string, last: string | undefined): Target | undefined {
    const chosen = this.of(id)
    return chosen !== undefined && chosen.insteadOf === last ? chosen.target : undefined
  }

  choose(id: string, last: string | undefined, target: Target): void {
    this.put(id, 'session' in target && target.session === last ? undefined : { target, insteadOf: last })
  }

  /** A conversation was sent something about it, so that is to know about the conversation. */
  sentTo(id: string, last: string | undefined, session: string): void {
    this.put(id, session === last ? undefined : { target: { session }, insteadOf: last, isSent: true })
  }

  /** Whether a conversation was not only chosen, but has got something about it as well. */
  isSent(id: string, session: string): boolean {
    const chosen = this.of(id)
    return chosen?.isSent === true && 'session' in chosen.target && chosen.target.session === session
  }

  /** Forget a choice that another conversation has come after, also in case the one before is back later. */
  settle(id: string, last: string | undefined): void {
    const chosen = this.of(id)
    if (chosen !== undefined && chosen.insteadOf !== last) this.put(id, undefined)
  }
}

/** A message on its way. The id of what it is about changes when that goes elsewhere meanwhile. */
export interface Sending { readonly id: string }

/** How far the sending of a message is. `failure` says why the last try did not get there. */
export type SendState = { readonly isGoing: true } | { readonly isGoing: false; readonly failure: string }

/** What an agent waits for: an answer the user can give in the box, or one to what only the page of the conversation shows. */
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

/** What dsh has for the files in its message fields. It is there, and only its class says so. */
type Drafts = Pick<ConversationController, 'createDrafts' | 'resolveDraftAttachments'>

/** What React subscribes to. */
export type Source<T> = Pick<Store<T>, 'getSnapshot' | 'subscribe'>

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

/** A conversation that was started here. */
export type Made = Pick<Attempt, 'session' | 'preset'>

/** `crypto.randomUUID` is not there on a page that comes over plain HTTP. */
const requestId = (): RequestId => Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('') as RequestId

export class Talk {
  readonly chosen = new Chosen({ key: KEYS.chosen, read: choiceFrom })
  /** The conversations that are at work for something, or were and have said something the user has not put away yet. */
  readonly followed = new BySubject<readonly string[]>({ key: KEYS.followed, read: value => Array.isArray(value) && value.every(isText) ? value : undefined })
  /** What is being sent. The page may show something else meanwhile, and come back before it is done. */
  readonly sends = new BySubject<SendState>()
  readonly sessions: Source<SessionListState>
  readonly workspaces: Source<WorkspaceSnapshot>
  /** The conversations in which an agent waits for the user: to allow something, or to answer. */
  readonly pending: Source<ReadonlyMap<string, Pending>>
  /** Set while this dsh has them. */
  models: Models | undefined
  /** As well. */
  unread: Unread | undefined
  /** As well. */
  triggers: { sessionOf(ctx: Context): InputTriggers } | undefined
  /** As well. */
  uploads: Uploads | undefined
  /** The empty conversations that new ones start in. */
  readonly blanks: Blanks
  /** Whose text is in the message field of a conversation. */
  readonly seats = new Seats()
  readonly #ctx: Services
  readonly #underway = new Set<{ id: string }>()
  /** The last message that has failed. */
  #failed: Attempt | undefined

  constructor(ctx: Services) {
    this.#ctx = ctx
    this.sessions = sourceOf(ctx.sessions.list)
    this.workspaces = sourceOf(ctx.workspaces.list)
    this.pending = sourceOf(ctx.uiSession.pendingInteractions)
    this.blanks = new Blanks(this, workspace => this.#create(workspace as WorkspaceId))
  }

  follow(id: string, session: string): void {
    const followed = this.followed.of(id) ?? []
    if (!followed.includes(session)) this.followed.put(id, [...followed, session])
  }

  /** The user has seen what was said there. */
  unfollow(id: string, session: string): void {
    const left = this.followed.of(id)?.filter(followed => followed !== session)
    this.followed.put(id, left?.length === 0 ? undefined : left)
  }

  /** The user knows what was said there, and dsh is not to remind them of it. */
  read(session: string): void {
    if (this.unread?.getSnapshot().get(session)?.completionUnread === true) this.unread.mark(session, false).catch(() => {})
  }

  /** The user is done with a conversation. What they say about the same next starts another one. */
  leave(id: string, session: string): void {
    this.unfollow(id, session)
    const target = this.chosen.of(id)?.target
    if (target !== undefined && 'session' in target && target.session === session) this.chosen.put(id, undefined)
  }

  /** Whether something about it was sent, and the user still waits for it to get there or for what comes of it. */
  isAbout(id: string): boolean {
    return this.sends.of(id) !== undefined || this.followed.of(id) !== undefined
  }

  /**
   * A message about something is on its way from here on, until it is said to be done.
   * @returns undefined while there is another one.
   */
  begin(id: string): Sending | undefined {
    // Asked right now: a second press comes before the first one is drawn.
    if (this.sends.of(id)?.isGoing === true) return undefined
    const sending = { id }
    this.#underway.add(sending)
    this.sends.put(id, { isGoing: true })
    return sending
  }

  /** @param failure - why it did not get there, in words. */
  finish(sending: Sending, failure?: string): void {
    this.#underway.delete(sending)
    this.sends.put(sending.id, failure === undefined ? undefined : { isGoing: false, failure })
  }

  /** Take along what is known for things that are elsewhere now. */
  move(placeOf: PlaceOf): void {
    for (const store of [this.chosen, this.followed, this.sends]) store.move(placeOf)
    for (const sending of this.#underway) sending.id = placeOf(sending.id)
  }

  /** Forget what is known for something that is gone for good. */
  drop(id: string): void {
    for (const store of [this.chosen, this.followed, this.sends]) store.put(id, undefined)
  }

  /**
   * Send a message without showing the conversation.
   * @returns the conversation that has got it.
   */
  async send({ blank, ...target }: Target & { readonly blank?: string | undefined }, { text, same = text, pictures = [], files = [], name }: Outbound): Promise<string> {
    await this.#ready()
    const [to, message] = [JSON.stringify(target), JSON.stringify([target, same, pictures.map(({ id }) => id), ...files.length === 0 ? [] : [files.map(({ id }) => id)]])]
    const again = this.#failed?.message === message && this.#isThere(this.#failed.session) && this.#isAsMade(this.#failed) ? this.#failed : undefined
    // A new one for sure, or one that is empty and kept for that. dsh would take any that is, in which the user may have begun to write.
    const { session, preset } = again ?? ('session' in target ? { session: target.session as SessionId, preset: undefined } : this.blanks.known(blank) ?? await this.#create(await this.#workspace(target.workspace)))
    const request = again?.request ?? requestId()
    try {
      await this.#using(session, async (face) => {
        const { openState, running } = face.getSnapshot()
        if (openState !== 'open') throw new TalkError('closed')
        const receipts = await Promise.all(files.map(file => this.#upload(session, file)))
        // In the queue it would wait until the agent is done, and could be edited without whoever has sent it knowing.
        const say = async (pictures: readonly Picture[]): Promise<Error | undefined> => {
          const answer = await face.prompt([
            ...pictures.map(({ name, mediaType, data }) => ({ type: 'image' as const, name, mediaType, data })),
            ...receipts.map(receiptId => ({ type: 'file' as const, receiptId })),
            { type: 'text', text },
          ], running ? 'steer' : 'queue', undefined, request)
          return answer.ok ? undefined : refusal(answer.error)
        }
        let failure = await say(pictures)
        // The user could only take them out together with what the message is about.
        if (failure !== undefined && isBlind(failure) && pictures.every(({ isNamed }) => isNamed === true)) failure = await say([])
        if (failure !== undefined) throw failure
        if (!('session' in target)) await face.rename(name).catch(() => {})
      })
    } catch (cause: unknown) {
      this.#failed = { message, to, session, preset, request }
      throw cause
    }
    this.blanks.spend(session)
    // The user has gone on. If they say later what did not get there, they want to say it once more.
    if (this.#failed?.to === to || this.#failed?.session === session) this.#failed = undefined
    return session
  }

  async #upload(session: SessionId, { file, name }: AddedFile): Promise<ReceiptId> {
    const answer = await this.uploads?.upload(session, file, name)
    if (answer?.ok !== true) throw answer === undefined ? new TalkError('files') : new Error(answer.error.message)
    return answer.value.receiptId
  }

  /** Whatever the user works in otherwise, what is said about something here may need the tools of plugins. */
  async #create(workspaceId: WorkspaceId): Promise<Made> {
    try {
      return { session: await this.#ctx.sessions.create({ workspaceId, agentPreset: WITH_TOOLS }), preset: WITH_TOOLS }
    } catch (cause: unknown) {
      // This dsh has it no longer, or in a state it cannot use. The one that is the default here is better than none.
      if ((cause as { rpcError?: { code?: string } } | null)?.rpcError?.code?.startsWith('agent-preset/') !== true) throw cause
      return { session: await this.#ctx.sessions.create({ workspaceId }) }
    }
  }

  /** Whether a conversation still has the way of working it was started in. dsh takes one that is empty for the next one the user starts, in theirs. */
  #isAsMade({ session, preset }: Made): boolean {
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

  /** Whether nothing was said yet in a conversation that was started here, and it is still what it was started as. */
  isBlank(made: Made): boolean {
    return this.#isThere(made.session) && this.sessions.getSnapshot().byId[made.session]?.blank === true && this.#isAsMade(made)
  }

  /**
   * dsh shows this conversation on its page by now. One that was kept empty here is the user's then. dsh takes the first empty
   * one it finds when they want a new one, though. If they have begun to write in another one before, that is what they come
   * back to without this, so it is shown in place of this one.
   */
  shown(session: string): void {
    if (this.blanks.known(session) === undefined) return
    // The page may have found what is in the box in the field, and have kept that.
    const before = this.seats.beforeIn(session)
    const isBegun = before === undefined ? hasBegunIn(session) : before.text.trim() !== ''
    const begun = isBegun ? undefined : this.#begunBeside(session)
    if (begun === undefined) this.blanks.spend(session)
    else this.#ctx.uiWorkspace.openSession(begun)
  }

  /** Another empty conversation in the same workspace, in which the user has begun to write. */
  #begunBeside(session: string): SessionId | undefined {
    const [{ byId }, { items, archivedSessionIds }] = [this.sessions.getSnapshot(), this.workspaces.getSnapshot()]
    const near = items.find(({ sessionIds }) => (sessionIds as readonly string[]).includes(session))?.sessionIds ?? []
    return near.find(id => id !== session && byId[id]?.blank === true && !archivedSessionIds.includes(id) && hasBegunIn(id))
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

  /**
   * Name a file in the message field of a conversation that is on the page, unless it is named there already.
   * @param mention - what stands for it in the message.
   */
  offer(session: string, { mention, label }: { readonly mention: string; readonly label: string }): void {
    const input = this.#input(session)
    const { draft } = input.state.getSnapshot()
    if (draft.includes(mention)) return
    input.addReferences([{ source: 'reference', ref: mention, label, appearance: 'file', clipboardText: mention }])
  }

  /** Put something into the message field of a conversation that is on the page, for the user to say something to it. */
  quote(session: string, text: string): void {
    this.#input(session).insertQuote(text)
  }

  /** Let the user go on writing in a conversation that is on the page. */
  focus(session: string): void {
    this.#input(session).focus()
  }

  /** The message field of a conversation that is on the page. */
  inputOf(session: string): DshInput {
    const { ctx } = this.#binding(session)
    return new DshInput(this.#ctx.conversation.input.for(ctx), this.triggers?.sessionOf(ctx))
  }

  /** Have files go with the next message the user sends from there. */
  attach(session: string, files: readonly File[]): void {
    if (files.length === 0) return
    const { conversation } = this.#ctx as { readonly conversation: Partial<Drafts> }
    const drafts = conversation.createDrafts?.(session as SessionId, files, this.uploads !== undefined) ?? []
    this.#input(session).addAttachments(drafts.map(({ id }) => id))
  }

  /** Take the files out again that have got into the field past the box, which has a place of its own for them. */
  detach(session: string, isOwn: (id: string) => boolean): readonly File[] {
    const [input, { conversation }] = [this.#input(session), this.#ctx as { readonly conversation: Partial<Drafts> }]
    const drafts = conversation.resolveDraftAttachments?.(input.state.getSnapshot().attachmentIds.filter(id => !isOwn(id))) ?? []
    for (const { id } of drafts) input.removeAttachment(id)
    return drafts.map(({ file }) => file)
  }

  #input(session: string): ReturnType<Services['conversation']['input']['for']> {
    return this.#ctx.conversation.input.for(this.#binding(session).ctx)
  }

  #binding(session: string): NonNullable<ReturnType<ISessions['binding']>> {
    const binding = this.#ctx.sessions.binding(session as SessionId)
    if (binding === undefined) throw new TalkError('closed')
    return binding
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
