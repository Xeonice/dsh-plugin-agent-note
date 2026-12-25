/** Host half: keeps the comments on the Markdown files of a workspace beside them, for the page and for agents. */
import type { Context } from '@deepseek-ai/cordis'
import { dshPath } from '@deepseek-ai/dsh-home-paths'
import { Comments } from './host/disk/comments.ts'
import { registerRecordGuard } from './host/agent-tools/guard.ts'
import { registerCommentRoutes } from './host/route.ts'
import { registerCommentTool } from './host/agent-tools/tools.ts'

export const name = 'md-comments'

// The page half is built on the editor and cannot load without it, so comments stop and start as a whole.
export const inject = ['tools', 'fs', 'workspaceFiles', 'sandboxPolicy', 'webServer', 'mdEditor']

export function apply(ctx: Context): void {
  const comments = new Comments(dshPath('state', 'dsh-plugin-md-comments', 'index.json'), (error) => { ctx.logger.warn('md-comments: %s', error) })
  registerRecordGuard(ctx, comments)
  registerCommentTool(ctx, comments)
  registerCommentRoutes(ctx, comments)
}
