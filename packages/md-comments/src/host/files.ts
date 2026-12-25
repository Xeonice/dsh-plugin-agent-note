/** Which files can have comments of this plugin: Markdown in the workspace, except notes. */
import { realpath } from 'node:fs/promises'
import { basename, dirname, join, sep } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { FsError } from '@deepseek-ai/dsh-fs'
import { dshPath } from '@deepseek-ai/dsh-home-paths'
import { findFile, isInside } from '../../../md-editor/src/shared-with-plugins/host/find.ts'
import { Refusal } from '../../../md-editor/src/shared-with-plugins/host/http.ts'

/** Notes have a plugin of their own, which keeps the comments on them in its own way. */
const NOTES = 'dsh-plugin-agent-note'
/** In a workspace only files right in one folder are notes, or in the one for those that were deleted, and not with every name. */
const NOTE_NAME = String.raw`[\p{L}\p{N}][\p{L}\p{N}._-]{0,79}\.md`
const NOTE_PATH = new RegExp(String.raw`/\.dsh/notes/(?:\.trash/)?${NOTE_NAME}$|/${NOTES}/notes/`, 'u')
const IS_NOTE_NAME = new RegExp(`^${NOTE_NAME}$`, 'u')

/** @returns the absolute path of a file a tab or an agent names, and the root of its workspace, both without links. */
export async function openFile(ctx: Context, session: string, path: string): Promise<{ readonly file: string; readonly root: string }> {
  const { target, root } = await findFile(ctx, session, path)
  const file = ctx.fs.processPath(target)
  // The user's own notes are outside of every workspace, which says less about them.
  if (await isNote(file, root) || isNotePath(target.displayPath)) throw new Refusal(403, 'A_NOTE', `"${path}" is a note`)
  if (root === undefined) throw new Refusal(403, 'OUTSIDE', `"${path}" is outside the workspace`)
  const info = await ctx.fs.stat(target)
  if (info === undefined) throw new FsError(`"${path}" does not exist`, 'FS_NOT_FOUND')
  if (info.type !== 'file') throw new FsError(`"${path}" is not a file`, 'FS_NOT_REGULAR_FILE')
  return { file, root }
}

/** @param file - its path without links. The directories where notes are may be links themselves. */
export async function isNote(file: string, root: string | undefined): Promise<boolean> {
  const real = async (shelf: string): Promise<string> => realpath(shelf).catch(() => shelf)
  if (isNotePath(file) || isInside(await real(dshPath('data', NOTES, 'notes')), file)) return true
  if (root === undefined || !IS_NOTE_NAME.test(basename(file))) return false
  const shelf = await real(join(root, '.dsh', 'notes'))
  return [shelf, join(shelf, '.trash')].includes(dirname(file))
}

const isNotePath = (path: string): boolean => NOTE_PATH.test(path.replaceAll(sep, '/'))
