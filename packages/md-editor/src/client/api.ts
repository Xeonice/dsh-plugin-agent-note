/** A Host API as the page uses it. */
import type { DocumentIo, DocumentSnapshot } from './open-file/document.ts'

/** Browsers refuse keepalive requests with a larger body. */
const KEEPALIVE_BYTES = 60 * 1024

/** A request the Host refused. `code` says why, when there is copy for it. */
export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export class HostApi {
  readonly #path: string

  /** @param path - prefix of its routes on the Host. */
  constructor(path: string) { this.#path = path }

  urlOf(endpoint: string, query: Record<string, string>): URL {
    // Relative to the document, so a page served below a path prefix still reaches its own Host.
    const url = new URL(`${this.#path}/${endpoint}`.slice(1), document.baseURI)
    url.search = new URLSearchParams(query).toString()
    return url
  }

  async call<T>(endpoint: string, query: Record<string, string>, init: RequestInit = {}): Promise<T> {
    const response = await fetch(this.urlOf(endpoint, query), {
      cache: 'no-store', ...init, ...typeof init.body === 'string' ? { headers: { 'content-type': 'application/json' } } : {},
    })
    if (response.ok) return await response.json() as T
    const body = await response.json().catch(() => undefined) as { code?: string; message?: string } | undefined
    throw new ApiError(response.status, body?.code ?? '', body?.message ?? `HTTP ${response.status}`)
  }

  /**
   * Disk access for a document that this endpoint reads and saves.
   * @param more - what else the Host is told with a text that takes the place of a version.
   */
  documentIo(endpoint: string, query: Record<string, string>, more?: (text: string, version: string | undefined) => object | undefined): DocumentIo {
    const bodyOf = (text: string, version: string | undefined): string => JSON.stringify({ ...more?.(text, version), text, version })
    // Keepalive lets the last save finish when the page is closing.
    const canKeepAlive = (body: string): boolean => new Blob([body]).size <= KEEPALIVE_BYTES
    return {
      // The desktop app has an address of its own for the page, and there the Host stops before the page does.
      outlasts: (text, version) => /^https?:/.test(document.baseURI) && canKeepAlive(bodyOf(text, version)),
      read: async () => {
        try {
          return await this.call<DocumentSnapshot>(endpoint, query)
        } catch (error: unknown) {
          // Without a code it is not the file that is missing, but whoever serves it.
          if (error instanceof ApiError && error.status === 404 && error.code !== '') return undefined
          throw error
        }
      },
      write: async (text, version) => {
        const body = bodyOf(text, version)
        try {
          return (await this.call<{ version: string }>(endpoint, query, { method: 'PUT', body, keepalive: canKeepAlive(body) })).version
        } catch (error: unknown) {
          if (error instanceof ApiError && error.status === 409) return undefined
          throw error
        }
      },
    }
  }
}
