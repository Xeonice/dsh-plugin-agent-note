/**
 * Goes between dsh's own file tools and the comments: agents change these only with the tool for it, and what the file
 * tools do to a file does not part it from its comments. A shell command is limited by the sandbox alone, so what one
 * does shows when somebody looks at the file next.
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-workspace-files'
import { FsError, type FsTarget } from '@deepseek-ai/dsh-fs'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { isMarkdown } from '../../../../md-editor/src/shared-with-plugins/host/find.ts'
import type { Comments } from '../disk/comments.ts'
import { numberOf } from '../disk/memory.ts'
import { fileOf } from '../disk/record.ts'
import { TOOL } from '../../shared-with-plugins/both/tool.ts'

/** The parts of a tool execution the file events carry as their actor. */
interface Actor {
  readonly agent?: { readonly session?: { readonly id: SessionId } }
  readonly host?: unknown
}

/** What one call of a tool has done so far. */
interface Doing {
  /** Files it has asked to edit, and not to delete. */
  readonly edits: Set<string>
  /** The file it has written last, of any kind. */
  wrote?: string
}

export function registerRecordGuard(ctx: Context, comments: Comments): void {
  const calls = new WeakMap<object, Doing>()
  const doing = (actor: object): Doing => {
    const known = calls.get(actor) ?? { edits: new Set() }
    calls.set(actor, known)
    return known
  }

  /** The Session a tool works for, unless it works on the files of another machine. */
  const sessionOf = (actor: object | undefined): SessionId | undefined => {
    const { agent, host } = (actor ?? {}) as Actor
    return host === undefined ? agent?.session?.id : undefined
  }
  const rootOf = async (session: SessionId): Promise<string | undefined> => {
    try {
      const scope = await ctx.workspaceFiles.scopeOf(session)
      return scope && ctx.fs.processPath(await ctx.fs.resolve(scope.workspaceRoot))
    } catch (error: unknown) {
      ctx.logger.warn('md-comments: %s', error)
      return undefined
    }
  }

  const refuseRecord = (target: FsTarget, actor: object | undefined): void => {
    if ((actor as Actor | undefined)?.host !== undefined) return
    if ([ctx.fs.processPath(target), target.displayPath].every(path => fileOf(path) === undefined)) return
    throw new FsError(`"${target.displayPath}" holds the comments on a file. Read and answer them with ${TOOL}`, 'FS_PERMISSION_DENIED')
  }
  /** A file that was renamed gets another number from being saved, and nothing would tell then what it was before. */
  const lookBefore = async (target: FsTarget, actor: object | undefined): Promise<void> => {
    const [path, session] = [ctx.fs.processPath(target), sessionOf(actor)]
    if (session === undefined || !isMarkdown(path)) return
    const number = numberOf(path)
    comments.look(path, rootOf(session), number)
    await number
  }

  // Ahead of every rule that may allow the change.
  ctx.on('fs/write-intent', async (target, actor, next) => {
    refuseRecord(target, actor)
    await lookBefore(target, actor)
    return next()
  }, { prepend: true })
  ctx.on('fs/edit-intent', async (target, actor, next) => {
    refuseRecord(target, actor)
    if (actor !== undefined) doing(actor).edits.add(ctx.fs.processPath(target))
    await lookBefore(target, actor)
    return next()
  }, { prepend: true })
  ctx.on('fs/delete-intent', async (target, actor, next) => {
    refuseRecord(target, actor)
    if (actor !== undefined) doing(actor).edits.delete(ctx.fs.processPath(target))
    return next()
  }, { prepend: true })

  ctx.on('fs/observed', (target, { kind }, actor) => {
    const [path, session] = [ctx.fs.processPath(target), sessionOf(actor)]
    if (actor === undefined || session === undefined) return
    const call = doing(actor)
    if (kind === 'present') {
      call.wrote = path
      if (isMarkdown(path)) comments.look(path, rootOf(session), numberOf(path))
      return
    }
    // A patch with a new name for a file writes that one, and then says that the first one is gone. It has asked to
    // edit it, as if only its text was to change.
    const { edits, wrote } = call
    if (edits.delete(path) && isMarkdown(path) && wrote !== undefined && isMarkdown(wrote)) comments.moved(path, wrote, rootOf(session), numberOf(wrote))
  })
}
