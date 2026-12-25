/** Host half: reads and saves the Markdown files of a Session's workspace for the editor in the page. */
import type { Context } from '@deepseek-ai/cordis'
import { FsVersion } from '@deepseek-ai/dsh-fs'
import { findFile } from './shared-with-plugins/host/find.ts'
import { Refusal, readMarkdown, readSave, serveApi } from './shared-with-plugins/host/http.ts'
import { API } from './both/contract.ts'

export const name = 'md-editor'

export const inject = ['fs', 'workspaceFiles', 'webServer']

export function apply(ctx: Context): void {
  // Plugins built on the editor name this in their `inject`, so they run only while it does.
  ctx.provide('mdEditor', true)
  serveApi(ctx, name, API, async ({ endpoint, query, request }) => {
    const { target, root } = await findFile(ctx, query.get('session') ?? '', query.get('path') ?? '')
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
