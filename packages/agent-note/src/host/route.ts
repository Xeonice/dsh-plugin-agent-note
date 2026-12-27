/** The HTTP API of the pages: list notes, read and save one, its pictures and comments, change where notes are, and hear about changes. */
import type { Context } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { Refusal, readBody, readBytes, readSave, serveApi, type Call } from '../../../md-editor/src/shared-with-plugins/host/http.ts'
import type { NoteChanges } from './changes.ts'
import type { NoteLibrary } from './disk/library.ts'
import { API, MAX_IMAGE_BYTES, type MarginChange, type NoteChange, type SavedBeside } from '../both/contract.ts'

export function registerNoteRoutes(ctx: Context, library: NoteLibrary, changes: NoteChanges): void {
  serveApi(ctx, 'agent-note', API, async (call) => {
    const result = await answer(call)
    if (call.request.method !== 'GET') changes.announce()
    return result
  })

  const answer = async ({ endpoint, query, request, response }: Call): Promise<object | undefined> => {
    const path = query.get('path') ?? ''
    switch (endpoint) {
      case 'GET /changes': changes.follow(response); return undefined
      case 'GET /notes': return library.list(query.get('q') ?? '')
      case 'GET /note': return library.read(path)
      case 'PUT /note': {
        const { text, version, more } = await readSave(request)
        return { version: (await library.write(path, text, version, undefined, besideIn(more))).version }
      }
      case 'GET /margin': return library.margin(path)
      case 'POST /margin': return library.changeMargin(path, await readBody(request) as MarginChange)
      case 'GET /image': {
        const { data, type } = await library.image(path, query.get('address') ?? '')
        response.writeHead(200, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
        response.end(data)
        return undefined
      }
      case 'POST /image': {
        const data = await readBytes(request, MAX_IMAGE_BYTES)
        if (data === undefined) throw new Refusal(413, 'IMAGE_TOO_LARGE', `a picture can have at most ${MAX_IMAGE_BYTES} bytes`)
        return library.addImage(path, data)
      }
      case 'POST /change': return library.change(await readBody(request) as NoteChange)
      // A tab names a note by its Session, and possibly relative to it.
      case 'GET /locate': {
        const session = query.get('session') ?? ''
        const scope = await ctx.workspaceFiles.scopeOf(session as SessionId)
        if (scope === undefined) throw new Refusal(404, 'NO_SESSION', `no session "${session}"`)
        await library.remember(scope.workspaceRoot)
        return { path: await library.whereIs(path, scope.workspaceRoot) }
      }
      default: throw new Refusal(404, 'NO_ENDPOINT', `nothing at "${endpoint}"`)
    }
  }
}

/** Only from a page that shows changes of agents, and can tell what they are now. */
const besideIn = ({ was, before }: Readonly<Record<string, unknown>>): SavedBeside | undefined =>
  typeof was === 'string' && typeof before === 'string' ? { was, before } : undefined
