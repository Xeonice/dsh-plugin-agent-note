/**
 * Tells the library which conversations work on comments. The page can only say that it has sent some, and by then the
 * agent may be done; but every message goes by here before a model reads it.
 */
import type { Context } from '@deepseek-ai/cordis'
import type { Session } from '@deepseek-ai/dsh-session'
import type { NoteLibrary } from '../disk/library.ts'
import { readMessage } from '../../both/message.ts'

export function followTurns(ctx: Context, library: NoteLibrary, changed: () => void): void {
  /** The sessions at work in each conversation. Its subagents can go on when its own turn is over. */
  const atWork = new Map<string, Set<string>>()
  /** What a conversation has done last is put down before its next turn begins. */
  let ending: Promise<unknown> = Promise.resolve()
  /** Whatever goes wrong here is no reason for an agent to stop. */
  const warn = (error: unknown): void => { ctx.logger.warn('agent-note: %s', error) }

  const start = ({ id, header: { origin, parentSession } }: Session): void => {
    if (parentSession !== undefined && (origin === 'subagent' || origin === 'rewind')) library.follow(id, parentSession, origin)
    const lead = library.leadOf(id)
    atWork.set(lead, (atWork.get(lead) ?? new Set<string>()).add(id))
  }
  const stop = ({ id }: Session): void => {
    const lead = library.leadOf(id)
    const sessions = atWork.get(lead)
    sessions?.delete(id)
    // Also at the end of a turn that had begun before this plugin was there, and got to the comments since.
    if (sessions !== undefined && sessions.size > 0) return
    atWork.delete(lead)
    ending = ending.then(() => library.end(lead)).then((isAny) => { if (isAny) changed() }).catch(warn)
  }

  ctx.on('session/event', (session, { type }) => {
    if (type === 'turn/start') start(session)
    // Also when the user has stopped it, or the model has failed.
    if (type === 'turn/end') stop(session)
  })
  ctx.on('session/disposed', stop)

  ctx.on('agent/pre-step', async ({ agent }, next) => {
    const decision = await next()
    if (decision.kind !== 'enter' || decision.messages.length === 0) return decision
    try {
      await ending
      const texts = decision.messages.flatMap(({ source, content }) => source.kind === 'user' ? content.flatMap(part => part.type === 'text' ? [part.text] : []) : [])
      const commented = texts.map(readMessage).flatMap(message => message === undefined || message.comments.length === 0 ? [] : [message.path])
      await library.begin(agent.session.id, commented)
    } catch (error: unknown) {
      warn(error)
    }
    return decision
  })
}
