/**
 * Keeps agents out of the user's own notes, and from replacing text a person changed in the agents' notes after
 * the agent last saw it.
 *
 * dsh has the second rule as a policy for every file, but ships it switched off. Here it covers notes only, for the
 * built-in file tools as well as the ones in this plugin, and other files keep whatever the user configured.
 */
import { sep } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { FsError, type FsObservation, type FsTarget, type FsVersion } from '@deepseek-ai/dsh-fs'
import type { NoteLibrary } from './library.ts'
import { noteNameOf } from './shared.ts'

/** The parts of a tool execution the file events carry as their actor. */
interface Actor {
  readonly agent?: { readonly session?: object }
  readonly host?: unknown
}

/** The note version the acting Session saw last, or undefined when it has not seen the note. */
export type LastSeen = (target: FsTarget, actor: object) => FsVersion | undefined

export function registerNoteGuard(ctx: Context): LastSeen {
  const seen = new WeakMap<object, Map<string, FsObservation>>()
  const lookUp = (target: FsTarget, actor: object | undefined): FsObservation | undefined => {
    const session = (actor as Actor | undefined)?.agent?.session
    return session === undefined ? undefined : seen.get(session)?.get(target.targetKey)
  }
  /** Notes reached through a link, such as a `.dsh/notes` that leads to `docs/notes`. Agents get their real path. */
  const linked = new Set<string>()
  const isNote = (target: FsTarget, actor: object | undefined): boolean => {
    // Targets of another execution host are not files of `ctx.fs`.
    if ((actor as Actor | undefined)?.host !== undefined) return false
    if (noteNameOf(ctx.fs.processPath(target).replaceAll(sep, '/')) !== undefined) return true
    if (noteNameOf(target.displayPath.replaceAll(sep, '/')) !== undefined) linked.add(target.targetKey)
    return linked.has(target.targetKey)
  }
  const requireSeen = (target: FsTarget, actor: object | undefined): { version: FsVersion } => {
    const last = lookUp(target, actor)
    if (last?.kind === 'present') return { version: last.version }
    throw last === undefined
      ? new FsError(`read "${target.displayPath}" before changing it`, 'FS_NOT_OBSERVED')
      : new FsError(`"${target.displayPath}" does not exist`, 'FS_NOT_FOUND')
  }

  ctx.on('fs/observed', (target, observation, actor) => {
    const session = (actor as Actor | undefined)?.agent?.session
    if (session === undefined || !isNote(target, actor)) return
    const targets = seen.get(session) ?? new Map<string, FsObservation>()
    seen.set(session, targets.set(target.targetKey, observation))
  })
  ctx.on('fs/write-intent', async (target, actor, next) => {
    if (!isNote(target, actor)) return next()
    const last = lookUp(target, actor)
    return last?.kind === 'present' ? { kind: 'replaceIfVersion', version: last.version } : { kind: 'createIfAbsent' }
  })
  ctx.on('fs/edit-intent', async (target, actor, next) => isNote(target, actor) ? requireSeen(target, actor) : next())
  ctx.on('fs/delete-intent', async (target, actor, next) => isNote(target, actor) ? requireSeen(target, actor) : next())

  return (target, actor) => {
    const last = lookUp(target, actor)
    return last?.kind === 'present' ? last.version : undefined
  }
}

/**
 * The user's own notes are not the agents' to change, whatever the sandbox allows. This covers the file tools;
 * a shell command is limited by the sandbox alone.
 */
export function protectLibrary(ctx: Context, library: NoteLibrary): void {
  const refuse = (target: FsTarget, actor: object | undefined): void => {
    if ((actor as Actor | undefined)?.host === undefined && library.contains(ctx.fs.processPath(target))) {
      throw new FsError(`"${target.displayPath}" is one of the user's own notes, which agents cannot change`, 'FS_PERMISSION_DENIED')
    }
  }
  // Ahead of every rule that may allow the change.
  ctx.on('fs/write-intent', async (target, actor, next) => { refuse(target, actor); return next() }, { prepend: true })
  ctx.on('fs/edit-intent', async (target, actor, next) => { refuse(target, actor); return next() }, { prepend: true })
  ctx.on('fs/delete-intent', async (target, actor, next) => { refuse(target, actor); return next() }, { prepend: true })
}
