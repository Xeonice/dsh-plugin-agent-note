/** The conversation a file is open beside, as far as comments need it: sending to it, and whether its agent can answer them. */
import type { Context } from '@deepseek-ai/cordis'
import type { ISession, ISessions, SessionListState, SessionReference, SessionSummary } from '@deepseek-ai/dsh-api-session-controller/client'
import type { WorkspaceSnapshot } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { Store } from '../../shared-with-plugins/client/store.ts'

declare module '@deepseek-ai/dsh-api-session-controller/client' {
  interface SessionReferenceSourceMap {
    /** One that is being sent comments. */
    mdComments: unknown
  }
}

type SessionId = SessionReference['sessionId']
export type RequestId = NonNullable<Parameters<ISession['prompt']>[3]>
/** The Host half of dsh has something else by the name of `sessions`, and its type is the one that `Context` has here. */
export type Services = Pick<Context, 'workspaces'> & { readonly sessions: Pick<ISessions, 'list' | 'using' | 'binding'> }

/** In this way of working an agent calls tools from programs it writes, */
const IN_PROGRAMS = 'ptc'
/** and models that come through this do not get what runs programs. */
const WITHOUT_PROGRAMS = 'antigravity'

/** Why comments were not sent, in a way the user can do something about. Of `unnoted` they were, and nobody has put that down. Of `nothing` there are none left. */
export type SendReason = 'missing' | 'archived' | 'closed' | 'unsaved' | 'unnoted' | 'nothing'

export class SendError extends Error {
  readonly reason: SendReason

  constructor(reason: SendReason, options?: ErrorOptions) {
    super(`the comments were not sent as they should be: ${reason}`, options)
    this.reason = reason
  }
}

/** What React subscribes to. */
export type Source<T> = Pick<Store<T>, 'getSnapshot' | 'subscribe'>

/** Stores of dsh need their `this`, which React does not keep. */
const sourceOf = <T>(store: Source<T>): Source<T> => ({ getSnapshot: () => store.getSnapshot(), subscribe: listener => store.subscribe(listener) })

/** A model, by what it comes through. */
export interface Provided { readonly provider: string }

/** What dsh has for the user to choose models with. It says which one a conversation goes on with, chosen or not. */
export interface Models {
  directoryFor(session: string): { readonly store: Source<{ readonly current: Provided | null }> }
}

/**
 * Whether the agent of a conversation does not get the tool for comments because its model comes through something that
 * does not pass on what runs programs. False as well when that is not known.
 * @param standing - the model for conversations in which none was used or chosen yet, as far as that is known.
 */
export function isWithoutTool(session: string, { byId }: SessionListState, standing?: Provided | null): boolean {
  const { agentPreset, modelSelection } = projected(byId[session as SessionId])
  const model = modelSelection && (modelSelection.next ?? modelSelection.lastUsed ?? standing)
  return agentPreset === IN_PROGRAMS && model?.provider === WITHOUT_PROGRAMS
}

/** What parts of dsh that this plugin does not need, and which may be missing, say of a conversation. */
const projected = (session: SessionSummary | undefined) => (session?.projectionValues ?? {}) as {
  readonly agentPreset?: string | null
  readonly modelSelection?: { readonly next?: Provided | null; readonly lastUsed?: Provided | null }
}

/** `crypto.randomUUID` is not there on a page that comes over plain HTTP. */
export const newRequest = (): RequestId => Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('') as RequestId

export class Conversations {
  readonly sessions: Source<SessionListState>
  readonly #workspaces: Source<WorkspaceSnapshot>
  readonly #ctx: Services
  /** Set while this dsh has them. */
  models: Models | undefined

  constructor(ctx: Services) {
    this.#ctx = ctx
    this.sessions = sourceOf(ctx.sessions.list)
    this.#workspaces = sourceOf(ctx.workspaces.list)
  }

  /**
   * Send a message to a conversation, whether its agent is at work or not.
   * @param request - dsh takes the same one only once. When nobody has answered, the message may have got there all the same.
   */
  async send(session: string, text: string, request: RequestId): Promise<void> {
    await this.#ready()
    const id = session as SessionId
    if (this.sessions.getSnapshot().byId[id] === undefined) throw new SendError('missing')
    // It would take the message, and nobody would see the answer.
    if (this.#workspaces.getSnapshot().archivedSessionIds.includes(id)) throw new SendError('archived')
    await this.#ctx.sessions.using(id, { source: 'mdComments' }, async (reference) => {
      const face = (await reference.ready).session
      const { removed, openState, running } = face.getSnapshot()
      if (removed) throw new SendError('missing')
      if (openState !== 'open') throw new SendError('closed')
      // In the queue it would wait until the agent is done, and could be edited without its comments knowing.
      const answer = await face.prompt([{ type: 'text', text }], running ? 'steer' : 'queue', undefined, request)
      if (!answer.ok) throw new Error(answer.error.message)
    })
  }

  /** What dsh would have a conversation go on with, chosen or not. Undefined when that is not known, as for one that is not on the page. */
  choiceOf(session: string): Source<{ readonly current: Provided | null }> | undefined {
    const isHere = this.#ctx.sessions.binding(session as SessionId) !== undefined
    const choice = isHere ? this.models?.directoryFor(session).store : undefined
    return choice && sourceOf(choice)
  }

  /** Right after the page has loaded, dsh knows of no conversation yet. */
  async #ready(): Promise<void> {
    await Promise.all([this.sessions, this.#workspaces].map(source => until<{ readonly phase: string }>(source, ({ phase }) => phase === 'ready')))
  }
}

/** Wait until something is so. */
export function until<T>(source: Source<T>, isSo: (value: T) => boolean): Promise<void> {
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
