/** The HTTP API of the pages: list notes, read and save one, its pictures, change where notes are, and hear about changes. */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import { FsError } from '@deepseek-ai/dsh-fs'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { NoteChanges } from './changes.ts'
import { NoteError, type NoteLibrary } from './library.ts'
import { API, MAX_IMAGE_BYTES, MAX_NOTE_BYTES, type NoteChange } from './shared.ts'

const STATUS_OF_CODE: Partial<Record<string, number>> = {
  ENOENT: 404,
  FS_NOT_FOUND: 404,
  FS_STALE_VERSION: 409,
  FS_NOT_OBSERVED: 409,
  FS_TOO_LARGE: 413,
}

export function registerNoteRoutes(ctx: Context, library: NoteLibrary, changes: NoteChanges): void {
  // `auth` stays at its default, so the Host has checked origin and credentials before this handler runs.
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: API,
    handler: async (request, response, peer) => {
      try {
        // A shared-session viewer is authenticated too, but notes belong to the person running this Host.
        if (peer?.principal.kind !== 'owner') throw new NoteError(403, 'FORBIDDEN', 'only the owner can open notes')
        const url = new URL(request.url ?? '/', 'http://localhost')
        const endpoint = `${request.method} ${url.pathname.slice(API.length)}`
        if (endpoint === 'GET /changes') { changes.follow(response); return }
        if (endpoint === 'GET /image') {
          const { data, type } = await library.image(url.searchParams.get('path') ?? '', url.searchParams.get('address') ?? '')
          response.writeHead(200, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
          response.end(data)
          return
        }
        const result = await handle(endpoint, url.searchParams, request)
        if (request.method !== 'GET') changes.announce()
        send(response, 200, result)
      } catch (error: unknown) {
        const code = (error as { code?: unknown }).code
        const status = error instanceof NoteError ? error.status : STATUS_OF_CODE[String(code)] ?? 500
        if (status === 500) ctx.logger.warn('agent-note: %s failed: %s', request.method, error)
        send(response, status, { code: typeof code === 'string' ? code : 'INTERNAL', message: error instanceof Error ? error.message : String(error) })
      }
    },
  }), 'agent-note: page API')

  const handle = async (endpoint: string, query: URLSearchParams, request: IncomingMessage): Promise<object> => {
    const path = query.get('path') ?? ''
    switch (endpoint) {
      case 'GET /notes': return library.list(query.get('q') ?? '')
      case 'GET /note': return library.read(path)
      case 'PUT /note': {
        const { text, version } = await readSave(request)
        return { version: await library.write(path, text, version) }
      }
      case 'POST /image': {
        const data = await readBytes(request, MAX_IMAGE_BYTES)
        if (data === undefined) throw new NoteError(413, 'IMAGE_TOO_LARGE', `a picture can have at most ${MAX_IMAGE_BYTES} bytes`)
        return library.addImage(path, data)
      }
      case 'POST /change': return library.change(await readBody(request) as NoteChange)
      // A tab names a note by its Session, and possibly relative to it.
      case 'GET /locate': {
        const session = query.get('session') ?? ''
        const scope = await ctx.workspaceFiles.scopeOf(session as SessionId)
        if (scope === undefined) throw new NoteError(404, 'NO_SESSION', `no session "${session}"`)
        await library.remember(scope.workspaceRoot)
        return { path: ctx.fs.processPath(await ctx.fs.resolve(path, { cwd: scope.workspaceRoot })) }
      }
      default: throw new NoteError(404, 'NO_ENDPOINT', `nothing at "${endpoint}"`)
    }
  }
}

async function readSave(request: IncomingMessage): Promise<{ text: string; version: string | undefined }> {
  const { text, version } = await readBody(request) as { text?: unknown; version?: unknown }
  if (typeof text !== 'string' || (version !== undefined && typeof version !== 'string')) {
    throw new NoteError(400, 'BAD_REQUEST', 'body needs text and an optional version')
  }
  if (Buffer.byteLength(text) > MAX_NOTE_BYTES) throw new FsError('note is too large', 'FS_TOO_LARGE')
  return { text, version }
}

async function readBody(request: IncomingMessage): Promise<object> {
  // JSON escaping can grow the body; the note's own limit is checked on the decoded text.
  const bytes = await readBytes(request, MAX_NOTE_BYTES * 2)
  if (bytes === undefined) throw new FsError('note is too large', 'FS_TOO_LARGE')
  let body: unknown
  try {
    body = JSON.parse(bytes.toString('utf8'))
  } catch { /* refused below */ }
  if (typeof body !== 'object' || body === null) throw new NoteError(400, 'BAD_REQUEST', 'body must be a JSON object')
  return body
}

/** @returns undefined when there is more than `limit`. */
async function readBytes(request: IncomingMessage, limit: number): Promise<Buffer | undefined> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size > limit) return undefined
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

function send(response: ServerResponse, status: number, body: object): void {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  response.end(JSON.stringify(body))
}
