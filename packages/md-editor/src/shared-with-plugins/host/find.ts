/** Which file a tab of the page means. */
import { readlink } from 'node:fs/promises'
import { dirname, extname, isAbsolute, relative, sep } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-workspace-files'
import type { FsTarget } from '@deepseek-ai/dsh-fs'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { Refusal } from './http.ts'
import { EXTENSIONS } from '../both/markdown-files.ts'

/** @returns the file a tab names, and the root of its workspace when it is inside. Links count for where they lead. */
export async function findFile(ctx: Context, session: string, path: string): Promise<{ readonly target: FsTarget; readonly root: string | undefined }> {
  const scope = await ctx.workspaceFiles.scopeOf(session as SessionId)
  if (scope === undefined) throw new Refusal(404, 'NO_SESSION', `no session "${session}"`)
  let target = await ctx.fs.resolve(path, { cwd: scope.workspaceRoot })
  let file = ctx.fs.processPath(target)
  // Only a link to a file that is gone is still a link here. Saving brings back the file, as it cannot replace the link.
  const lost = await readlink(file).catch(() => undefined)
  if (lost !== undefined) {
    target = await ctx.fs.resolve(lost, { cwd: dirname(file) })
    file = ctx.fs.processPath(target)
  }
  if (!isMarkdown(file)) throw new Refusal(415, 'NOT_MARKDOWN', `"${path}" is not a Markdown file`)
  const root = ctx.fs.processPath(await ctx.fs.resolve(scope.workspaceRoot))
  return { target, root: isInside(root, file) ? root : undefined }
}

export const isMarkdown = (path: string): boolean => EXTENSIONS.includes(extname(path).slice(1).toLowerCase())

/** Whether a path is that of a directory, or of anything in it. Both are absolute, and links are not looked at. */
export function isInside(directory: string, path: string): boolean {
  const inside = relative(directory, path)
  return inside !== '..' && !inside.startsWith(`..${sep}`) && !isAbsolute(inside)
}
