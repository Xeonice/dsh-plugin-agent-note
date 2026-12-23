/** The Host API as the pages use it. */
import { API, type NoteChange, type NoteList } from '../shared.ts'
import type { NoteIo, NoteSnapshot } from './document.ts'

/** Browsers refuse keepalive requests with a larger body. */
const KEEPALIVE_BYTES = 60 * 1024
const RETRY_MS = 5000

/** A request the Host refused. `code` says why, when there is copy for it. */
export class NoteApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export interface NoteApi {
  list(query: string): Promise<NoteList>
  change(change: NoteChange): Promise<{ readonly path?: string }>
  /** Path of the note a Session's file address names. */
  locate(sessionId: string, path: string): Promise<string>
  /** Call `changed` after every (re)connection and every change. No connection is held while the page is hidden. */
  follow(changed: () => void): () => void
}

export const noteApi: NoteApi = {
  list: query => call('notes', { q: query }),
  change: change => call('change', {}, { method: 'POST', body: JSON.stringify(change) }),
  locate: async (session, path) => (await call<{ path: string }>('locate', { session, path })).path,
  follow(changed) {
    let source: EventSource | undefined
    let retry: ReturnType<typeof setTimeout> | undefined
    const close = (): void => {
      clearTimeout(retry)
      source?.close()
      source = undefined
    }
    const open = (): void => {
      if (source !== undefined || document.visibilityState === 'hidden') return
      source = new EventSource(urlOf('changes', {}))
      source.onmessage = changed
      source.onerror = () => {
        // The browser reconnects after a lost connection, but gives up after a refused one.
        if (source?.readyState !== EventSource.CLOSED) return
        close()
        retry = setTimeout(open, RETRY_MS)
      }
    }
    // Browsers allow one site only about six connections, and hidden pages would use them up.
    const onVisibility = (): void => { if (document.visibilityState === 'hidden') close(); else open() }
    document.addEventListener('visibilitychange', onVisibility)
    open()
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      close()
    }
  },
}

export function noteIo(path: string): NoteIo {
  return {
    async read() {
      try {
        return await call<NoteSnapshot>('note', { path })
      } catch (error: unknown) {
        if (error instanceof NoteApiError && error.status === 404) return undefined
        throw error
      }
    },
    async write(text, version) {
      const body = JSON.stringify({ text, version })
      try {
        // Keepalive lets the last save finish when the page is closing.
        const keepalive = new Blob([body]).size <= KEEPALIVE_BYTES
        return (await call<{ version: string }>('note', { path }, { method: 'PUT', body, keepalive })).version
      } catch (error: unknown) {
        if (error instanceof NoteApiError && error.status === 409) return undefined
        throw error
      }
    },
  }
}

function urlOf(endpoint: string, query: Record<string, string>): URL {
  // Relative to the document, so a page served below a path prefix still reaches its own Host.
  const url = new URL(`${API}/${endpoint}`.slice(1), document.baseURI)
  url.search = new URLSearchParams(query).toString()
  return url
}

async function call<T>(endpoint: string, query: Record<string, string>, init: RequestInit = {}): Promise<T> {
  const response = await fetch(urlOf(endpoint, query), {
    cache: 'no-store', ...init, ...init.body == null ? {} : { headers: { 'content-type': 'application/json' } },
  })
  if (response.ok) return await response.json() as T
  const body = await response.json().catch(() => undefined) as { code?: string; message?: string } | undefined
  throw new NoteApiError(response.status, body?.code ?? '', body?.message ?? `HTTP ${response.status}`)
}
