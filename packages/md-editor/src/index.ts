/** Host half: reads and saves the Markdown files of a Session's workspace for the editor in the page. */
import { readlink } from 'node:fs/promises'
import { dirname, extname, relative, isAbsolute, sep } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-workspace-files'
import { FsVersion, type FsTarget } from '@deepseek-ai/dsh-fs'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { Refusal, readMarkdown, readSave, serveApi } from './http.ts'
import { API, EXTENSIONS } from './shared.ts'

export const name = 'md-editor'

export const inject = ['fs', 'workspaceFiles', 'webServer']

export function apply(ctx: Context): void {
  // Plugins built on the editor name this in their `inject`, so they run only while it does.
  ctx.provide('mdEditor', true)
  serveApi(ctx, name, API, async ({ endpoint, query, request }) => {
    const { target, root } = await find(ctx, query.get('session') ?? '', query.get('path') ?? '')
    switch (endpoint) {
      // dsh shows files from anywhere, so the user can look at those too.
      case 'GET /file': return { ...await readMarkdown(ctx.fs, target), ...root === undefined && { readOnly: true } }
      case 'PUT /file': {
        if (root === undefined) throw new Refusal(403, 'OUTSIDE', 'only files in the workspace can be changed')
        const { text, version } = await readSave(request)
        const outcome = await ctx.fs.writeText(
          target,
          text,
          version === undefined ? { kind: 'createIfAbsent' } : { kind: 'replaceIfVersion', version: FsVersion(version) },
          undefined,
          // A Session's sandbox mode limits its agent. This is the user's own edit, so it only stays in the workspace.
          { mode: 'workspace-write', workspaceRoot: root },
        )
        return { version: outcome.version }
      }
      default: throw new Refusal(404, 'NO_ENDPOINT', `nothing at "${endpoint}"`)
    }
  })
}

/** @returns the file a tab names, and the root of its workspace when it is inside. Links count for where they lead. */
async function find(ctx: Context, session: string, path: string): Promise<{ readonly target: FsTarget; readonly root: string | undefined }> {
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
  if (!EXTENSIONS.includes(extname(file).slice(1).toLowerCase())) throw new Refusal(415, 'NOT_MARKDOWN', `"${path}" is not a Markdown file`)
  const root = ctx.fs.processPath(await ctx.fs.resolve(scope.workspaceRoot))
  const inside = relative(root, file)
  return { target, root: inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside) ? undefined : root }
}
