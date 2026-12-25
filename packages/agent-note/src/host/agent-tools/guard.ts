/**
 * Keeps dsh's own file tools from doing to notes what a person could not take back: agents replace text only when
 * they have seen its latest version, delete notes only into the trash, and change the user's own notes and the comments
 * on any only with the note tools, which see to that.
 *
 * dsh has the first rule as a policy for every file, but ships it switched off. Here it covers notes only, and other
 * files keep whatever the user configured. A shell command is limited by the sandbox alone.
 */
import { posix, sep } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { FsError, type FsObservation, type FsTarget, type FsVersion } from '@deepseek-ai/dsh-fs'
import type { NoteLibrary } from '../disk/library.ts'
import { isMarginPath, isTrashPath, noteNameOf } from '../../both/contract.ts'

/** The parts of a tool execution the file events carry as their actor. */
interface Actor {
  readonly agent?: { readonly session?: object }
  readonly host?: unknown
  readonly name?: string
  readonly arguments?: unknown
}

/** The version of a note the acting Session saw last, or undefined when it has not seen the note. */
export type LastSeen = (target: FsTarget, actor: object) => FsVersion | undefined

export function registerNoteGuard(ctx: Context, library: NoteLibrary): LastSeen {
  const seen = new WeakMap<object, Map<string, FsObservation>>()
  const lookUp = (target: FsTarget, actor: object | undefined): FsObservation | undefined => {
    const session = (actor as Actor | undefined)?.agent?.session
    return session === undefined ? undefined : seen.get(session)?.get(target.targetKey)
  }

  /** Notes reached through a link, such as a `.dsh/notes` that leads to `docs/notes`. Agents get their real path. */
  const linked = new Set<string>()
  /** What a file is to the notes: one of the agents', what is beside it, in their trash, in the user's library, or nothing. */
  const kindOf = (target: FsTarget, actor: object | undefined): 'note' | 'margin' | 'trash' | 'mine' | undefined => {
    // Targets of another execution host are not files of `ctx.fs`.
    if ((actor as Actor | undefined)?.host !== undefined) return undefined
    const path = ctx.fs.processPath(target)
    const paths = [path, target.displayPath].map(item => item.replaceAll(sep, '/'))
    const place = library.known(path)
    if (place?.trashed === true || paths.some(isTrashPath)) return 'trash'
    if (library.contains(path)) return 'mine'
    if (library.isMargin(path) || paths.some(isMarginPath)) return 'margin'
    if (paths.some(item => noteNameOf(item) !== undefined)) linked.add(target.targetKey)
    return place !== undefined || linked.has(target.targetKey) ? 'note' : undefined
  }

  const requireSeen = (target: FsTarget, actor: object | undefined): { version: FsVersion } => {
    const last = lookUp(target, actor)
    if (last?.kind === 'present') return { version: last.version }
    throw last === undefined
      ? new FsError(`read "${target.displayPath}" before changing it`, 'FS_NOT_OBSERVED')
      : new FsError(`"${target.displayPath}" does not exist`, 'FS_NOT_FOUND')
  }
  const refuse = async (target: FsTarget, actor: object | undefined, isDelete: boolean): Promise<void> => {
    // Without it, notes behind a link are not known. No other file has to wait for what goes wrong there.
    await library.ready(ctx.fs.processPath(target)).catch((error: unknown) => { ctx.logger.warn('agent-note: %s', error) })
    const kind = kindOf(target, actor)
    const advice = kind === 'mine' ? 'is one of the user\'s own notes. Change it with note_edit, note_write or note_manage'
      : kind === 'margin' ? 'holds the comments on a note. Read and answer them with note_comment'
      : kind === 'trash' ? 'is in the trash of the notes. Restore it with note_manage before changing it'
      : kind === 'note' && isDelete ? 'is a note. Move it to the trash with note_manage, so that the user can restore it' : undefined
    if (advice !== undefined) throw new FsError(`"${target.displayPath}" ${advice}`, 'FS_PERMISSION_DENIED')
  }

  ctx.on('fs/observed', (target, observation, actor) => {
    const session = (actor as Actor | undefined)?.agent?.session
    if (session === undefined || kindOf(target, actor) === undefined) return
    const targets = seen.get(session) ?? new Map<string, FsObservation>()
    seen.set(session, targets.set(target.targetKey, observation))
  })
  // Ahead of every rule that may allow the change.
  ctx.on('fs/write-intent', async (target, actor, next) => { await refuse(target, actor, false); return next() }, { prepend: true })
  ctx.on('fs/edit-intent', async (target, actor, next) => {
    await refuse(target, actor, movesAway([ctx.fs.processPath(target), target.displayPath], actor))
    return next()
  }, { prepend: true })
  ctx.on('fs/delete-intent', async (target, actor, next) => { await refuse(target, actor, true); return next() }, { prepend: true })
  ctx.on('fs/write-intent', async (target, actor, next) => {
    if (kindOf(target, actor) !== 'note') return next()
    const last = lookUp(target, actor)
    return last?.kind === 'present' ? { kind: 'replaceIfVersion', version: last.version } : { kind: 'createIfAbsent' }
  })
  ctx.on('fs/edit-intent', async (target, actor, next) => kindOf(target, actor) === 'note' ? requireSeen(target, actor) : next())

  return (target, actor) => {
    const last = lookUp(target, actor)
    return last?.kind === 'present' ? last.version : undefined
  }
}

/** Whether an `apply_patch` puts a file elsewhere, which dsh asks about as if only its text changed. */
function movesAway(paths: readonly string[], actor: object | undefined): boolean {
  const { name, arguments: given } = (actor ?? {}) as Actor
  const input = name === 'apply_patch' ? (given as { readonly input?: unknown } | undefined)?.input : undefined
  if (typeof input !== 'string') return false
  return [...input.matchAll(/^\*\*\* Update File: (.+)\r?\n\*\*\* Move to: /gm)].some(([, from]) => {
    // Relative to where the Session works, which may be below what it changes.
    const end = posix.normalize(from!.trim().replaceAll(sep, '/')).replace(/^(?:\.\.\/)+|^\//, '')
    return paths.some(path => `/${path.replaceAll(sep, '/')}`.endsWith(`/${end}`))
  })
}
