/** The HTTP API of the page: the comments on a file, and what the user does to them. */
import type { Context } from '@deepseek-ai/cordis'
import { Refusal, readBody, serveApi } from '../../../md-editor/src/shared-with-plugins/host/http.ts'
import type { Comments } from './disk/comments.ts'
import { openFile } from './files.ts'
import { API, type FileChange } from '../both/contract.ts'

export function registerCommentRoutes(ctx: Context, comments: Comments): void {
  serveApi(ctx, 'md-comments', API, async ({ endpoint, query, request }) => {
    const { file, root } = await openFile(ctx, query.get('session') ?? '', query.get('path') ?? '')
    switch (endpoint) {
      case 'GET /comments': return comments.read(file, root)
      case 'POST /comments': return comments.change(file, root, await readBody(request) as FileChange)
      default: throw new Refusal(404, 'NO_ENDPOINT', `nothing at "${endpoint}"`)
    }
  })
}
