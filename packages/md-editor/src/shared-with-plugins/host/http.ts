/** What a Host needs to let the editor in the page read and save Markdown. Plugins that use the editor build on it too. */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import { FsError, type FileSystem, type FsTarget } from '@deepseek-ai/dsh-fs'
import type {} from '@deepseek-ai/dsh-host-webserver'
import { MAX_TEXT_BYTES } from '../both/markdown-files.ts'

/** A request that is refused. `code` tells the page which copy to show. */
export class Refusal extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const STATUS_OF_CODE: Partial<Record<string, number>> = {
  ENOENT: 404,
  FS_NOT_FOUND: 404,
  FS_PERMISSION_DENIED: 403,
  FS_STALE_VERSION: 409,
  FS_NOT_OBSERVED: 409,
  FS_TOO_LARGE: 413,
  FS_NOT_TEXT: 415,
  FS_NOT_REGULAR_FILE: 415,
}

export interface Call {
  /** Method and path below the API, as in `GET /file`. */
  readonly endpoint: string
  readonly query: URLSearchParams
  readonly request: IncomingMessage
  readonly response: ServerResponse
}

/**
 * Serve an API for the page below `path`, to the person running this Host only.
 * @param answer - returns what to send as JSON, or undefined when it has answered by itself.
 */
export function serveApi(ctx: Context, name: string, path: string, answer: (call: Call) => Promise<object | undefined>): void {
  // `auth` stays at its default, so the Host has checked origin and credentials before this handler runs.
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path,
    handler: async (request, response, peer) => {
      try {
        // A shared-session viewer is authenticated too, but the files belong to the person running this Host.
        if (peer?.principal.kind !== 'owner') throw new Refusal(403, 'FORBIDDEN', 'only the owner can open this')
        const url = new URL(request.url ?? '/', 'http://localhost')
        const result = await answer({ endpoint: `${request.method} ${url.pathname.slice(path.length)}`, query: url.searchParams, request, response })
        if (result !== undefined) send(response, 200, result)
      } catch (error: unknown) {
        const code = (error as { code?: unknown }).code
        const status = error instanceof Refusal ? error.status : STATUS_OF_CODE[String(code)] ?? 500
        if (status === 500) ctx.logger.warn('%s: %s failed: %s', name, request.method, error)
        send(response, status, { code: typeof code === 'string' ? code : 'INTERNAL', message: error instanceof Error ? error.message : String(error) })
      }
    },
  }), `${name}: page API`)
}

/** Where dsh looks for zero bytes to tell text from other files. */
const SAMPLE_BYTES = 8192

/** Read Markdown with the version it has on disk. */
export async function readMarkdown(fs: FileSystem, target: FsTarget): Promise<{ text: string; version: string }> {
  // Stat before reading: a change in between leaves an older version, which a later save then refuses.
  const info = await fs.stat(target)
  if (info === undefined) throw new FsError(`"${target.displayPath}" does not exist`, 'FS_NOT_FOUND')
  const bytes = await fs.readBytes(target, undefined, MAX_TEXT_BYTES)
  let text: string | undefined
  try {
    // `fs.readText` leaves out a byte order mark, and the first save would then remove it from the file.
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch { /* refused below */ }
  if (text === undefined || bytes.subarray(0, SAMPLE_BYTES).includes(0)) throw new FsError(`"${target.displayPath}" is not UTF-8 text`, 'FS_NOT_TEXT')
  return { text, version: info.version }
}

/** What the page sends to save: the text, and the version it started from. Without a version, there was no file. `more` is up to the plugin. */
export async function readSave(request: IncomingMessage): Promise<{ text: string; version: string | undefined; more: Readonly<Record<string, unknown>> }> {
  const { text, version, ...more } = await readBody(request) as Record<string, unknown>
  if (typeof text !== 'string' || (version !== undefined && typeof version !== 'string')) {
    throw new Refusal(400, 'BAD_REQUEST', 'body needs text and an optional version')
  }
  if (Buffer.byteLength(text) > MAX_TEXT_BYTES) throw tooLarge()
  return { text, version, more }
}

export async function readBody(request: IncomingMessage): Promise<object> {
  // JSON escaping can grow the body; the limit for the text is checked once it is decoded.
  const bytes = await readBytes(request, MAX_TEXT_BYTES * 2)
  if (bytes === undefined) throw tooLarge()
  let body: unknown
  try {
    body = JSON.parse(bytes.toString('utf8'))
  } catch { /* refused below */ }
  if (typeof body !== 'object' || body === null) throw new Refusal(400, 'BAD_REQUEST', 'body must be a JSON object')
  return body
}

/** @returns undefined when there is more than `limit`. */
export async function readBytes(request: IncomingMessage, limit: number): Promise<Buffer | undefined> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size > limit) return undefined
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

const tooLarge = (): FsError => new FsError(`text can have at most ${MAX_TEXT_BYTES} bytes`, 'FS_TOO_LARGE')

function send(response: ServerResponse, status: number, body: object): void {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  response.end(JSON.stringify(body))
}
