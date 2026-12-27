/**
 * Host half: the agents' note tools, and the API of the note pages.
 *
 * Notes stay ordinary Markdown files, so the built-in `read` tool works on all of them, and `edit` on those agents
 * keep. The guard covers these tools too: no agent overwrites text that a person changed after the agent last saw it.
 */
import { sep } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-workspace-files'
import type {} from '@deepseek-ai/dsh-host-webserver'
import { NoteChanges } from './host/changes.ts'
import { followTurns } from './host/agent-tools/follow-turns.ts'
import { registerNoteGuard } from './host/agent-tools/guard.ts'
import { NoteLibrary } from './host/disk/library.ts'
import { recordEdits } from './host/agent-tools/record-edits.ts'
import { registerNoteRoutes } from './host/route.ts'
import { noteNameOf } from './both/contract.ts'
import { registerNoteTools } from './host/agent-tools/tools.ts'

export const name = 'agent-note'

// The page half is put together from the editor and the box and cannot load without either, so the notes stop and start as a whole.
export const inject = ['tools', 'fs', 'workspaceFiles', 'sandboxPolicy', 'webServer', 'mdEditor', 'quickChat']

export function apply(ctx: Context): void {
  const library = new NoteLibrary(ctx)
  const changes = new NoteChanges(library)
  registerNoteTools(ctx, registerNoteGuard(ctx, library), library, () => { changes.announce() })
  recordEdits(ctx, library, () => { changes.announce() })
  followTurns(ctx, library, () => { changes.announce() })
  registerNoteRoutes(ctx, library, changes)
  ctx.on('fs/observed', (target) => {
    if (noteNameOf(ctx.fs.processPath(target).replaceAll(sep, '/')) !== undefined) changes.announce()
  })
  ctx.effect(() => () => { changes.close() }, 'agent-note: page connections')
  // The plugin can be updated, or dsh left, while an agent is at work.
  ctx.effect(() => () => library.close(), 'agent-note: conversations at work')
}
