/** Tells open pages that notes changed. A page then reads the list again, so an event only says whether pictures did. */
import { watch, type FSWatcher } from 'node:fs'
import type { ServerResponse } from 'node:http'
import type { NoteLibrary } from './disk/library.ts'
import { IMAGES_DIR } from '../both/contract.ts'

/** Changes arrive in bursts: one save is several events on disk. */
const SETTLE_MS = 100
const HEARTBEAT_MS = 25_000

export class NoteChanges {
  readonly #library: NoteLibrary
  readonly #pages = new Set<{ readonly tell: () => void; readonly close: () => void }>()

  constructor(library: NoteLibrary) { this.#library = library }

  /** Something this plugin did, or saw an agent do. Edits by other programs are found by watching. */
  announce(): void {
    for (const page of this.#pages) page.tell()
  }

  /** Keep one page informed until it disconnects. It hears once right away, to load the list. */
  follow(response: ServerResponse): void {
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
    response.write('retry: 2000\ndata:\n\n')
    const watchers = new Map<string, FSWatcher>()
    let timer: NodeJS.Timeout | undefined
    let pictures = false
    const tell = (): void => {
      timer ??= setTimeout(() => {
        timer = undefined
        response.write(pictures ? 'data:pictures\n\n' : 'data:\n\n')
        pictures = false
        void watchAll()
      }, SETTLE_MS)
    }
    // A workspace has no notes directory until its first note, so this runs again after every change.
    const watchAll = async (): Promise<void> => {
      const shelves = await this.#library.shelves()
      if (!this.#pages.has(page)) return
      for (const { dir } of shelves) if (!watchers.has(dir)) {
        const stop = (): void => { watchers.get(dir)?.close(); watchers.delete(dir) }
        try {
          watchers.set(dir, watch(dir, { recursive: true }, (_event, file) => {
            pictures ||= file?.startsWith(IMAGES_DIR) === true
            tell()
          }).on('error', stop))
        } catch {
          // The page also reads the list whenever it comes back to the front.
        }
      }
    }
    const heartbeat = setInterval(() => { response.write(':\n\n') }, HEARTBEAT_MS)
    const page = {
      tell,
      close: (): void => {
        this.#pages.delete(page)
        clearInterval(heartbeat)
        clearTimeout(timer)
        for (const watcher of watchers.values()) watcher.close()
        response.end()
      },
    }
    this.#pages.add(page)
    response.once('close', page.close)
    void watchAll()
  }

  close(): void {
    for (const page of [...this.#pages]) page.close()
  }
}
