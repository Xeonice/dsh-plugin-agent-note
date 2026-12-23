/** The Host API as the pages use it. */
import { ApiError, HostApi, type DocumentIo, type Pictures } from 'dsh-plugin-md-editor/client'
import { API, IMAGE_TYPES, MAX_IMAGE_BYTES, imageNameOf, type NoteChange, type NoteList } from '../shared.ts'

const RETRY_MS = 5000

const api = new HostApi(API)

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
  list: query => api.call('notes', { q: query }),
  change: change => api.call('change', {}, { method: 'POST', body: JSON.stringify(change) }),
  locate: async (session, path) => (await api.call<{ path: string }>('locate', { session, path })).path,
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
    source = new EventSource(api.urlOf('changes', {}))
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

export const noteIo = (path: string): DocumentIo => api.documentIo('note', { path })

export function notePictures(path: string): Pictures {
  return {
    urlOf: address => /^https?:\/\//i.test(address) ? address
      : imageNameOf(address) === undefined ? undefined : api.urlOf('image', { path, address, edition: String(edition) }).href,
    // Others are not kept with the note, so nothing is heard about them.
    follow: (address, changed) => imageNameOf(address) === undefined ? () => {} : noteApi.follow((pictures) => { if (pictures) changed() }),
    accept: Object.values(IMAGE_TYPES).join(),
    async add(file) {
      if (!file.type.startsWith('image/')) throw new ApiError(415, 'NOT_AN_IMAGE', `"${file.name}" is not a picture`)
      if (file.size > MAX_IMAGE_BYTES) throw new ApiError(413, 'IMAGE_TOO_LARGE', `"${file.name}" is too large`)
      return (await api.call<{ address: string }>('image', { path }, { method: 'POST', body: file })).address
    },
  }
}
