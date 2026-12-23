/** The Host API as the pages use it. */
import { API, MAX_IMAGE_BYTES, imageNameOf, type NoteChange, type NoteList } from '../shared.ts'
import type { NoteIo, NoteSnapshot } from './document.ts'
import type { NotePictures } from './editor/pictures.ts'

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
  /**
   * Call `changed` after every (re)connection and every change, and say whether pictures may have changed too. No
   * connection is held while the page is hidden.
   */
  follow(changed: (pictures: boolean) => void): () => void
}

export const noteApi: NoteApi = {
  list: query => call('notes', { q: query }),
  change: change => call('change', {}, { method: 'POST', body: JSON.stringify(change) }),
  locate: async (session, path) => (await call<{ path: string }>('locate', { session, path })).path,
  follow(changed) {
    const follower = (pictures: boolean): void => { changed(pictures) }
    followers.add(follower)
    if (followers.size === 1) disconnect = connect((pictures) => { for (const follower of followers) follower(pictures) })
    // The others have heard already that the connection is there.
    else changed(false)
    return () => {
      followers.delete(follower)
      if (followers.size === 0) disconnect?.()
    }
  },
}

/** Browsers allow one site only about six connections, so everything on the page shares one. */
const followers = new Set<(pictures: boolean) => void>()
let disconnect: (() => void) | undefined
/** Goes up when stored pictures may have changed. Browsers load the same address only once for a page. */
let edition = 0

function connect(changed: (pictures: boolean) => void): () => void {
  let source: EventSource | undefined
  let retry: ReturnType<typeof setTimeout> | undefined
  /** Whether changes may have gone unheard since the last message. */
  let missed = false
  const close = (): void => {
    clearTimeout(retry)
    source?.close()
    source = undefined
    missed = true
  }
  const open = (): void => {
    if (source !== undefined || document.visibilityState === 'hidden') return
    source = new EventSource(urlOf('changes', {}))
    source.onmessage = ({ data }) => {
      const pictures = data === 'pictures' || missed
      missed = false
      if (pictures) edition += 1
      changed(pictures)
    }
    source.onerror = () => {
      missed = true
      // The browser reconnects after a lost connection, but gives up after a refused one.
      if (source?.readyState !== EventSource.CLOSED) return
      close()
      retry = setTimeout(open, RETRY_MS)
    }
  }
  // Hidden pages would use the connections up.
  const onVisibility = (): void => { if (document.visibilityState === 'hidden') close(); else open() }
  document.addEventListener('visibilitychange', onVisibility)
  open()
  return () => {
    document.removeEventListener('visibilitychange', onVisibility)
    close()
    // Nobody hears about the changes from here on.
    edition += 1
  }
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

export function notePictures(path: string): NotePictures {
  return {
    urlOf: address => /^https?:\/\//i.test(address) ? address
      : imageNameOf(address) === undefined ? undefined : urlOf('image', { path, address, edition: String(edition) }).href,
    follow: changed => noteApi.follow((pictures) => { if (pictures) changed() }),
    async add(file) {
      if (!file.type.startsWith('image/')) throw new NoteApiError(415, 'NOT_AN_IMAGE', `"${file.name}" is not a picture`)
      if (file.size > MAX_IMAGE_BYTES) throw new NoteApiError(413, 'IMAGE_TOO_LARGE', `"${file.name}" is too large`)
      return (await call<{ address: string }>('image', { path }, { method: 'POST', body: file })).address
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
    cache: 'no-store', ...init, ...typeof init.body === 'string' ? { headers: { 'content-type': 'application/json' } } : {},
  })
  if (response.ok) return await response.json() as T
  const body = await response.json().catch(() => undefined) as { code?: string; message?: string } | undefined
  throw new NoteApiError(response.status, body?.code ?? '', body?.message ?? `HTTP ${response.status}`)
}
