/** What a plugin with an editor does to the page as a whole. Both return how to undo it. */
import type { DocumentSnapshot, OpenDocuments, Unsaved } from './open-file/document.ts'

export function addStyles(plugin: string, css: string): () => void {
  const style = document.createElement('style')
  style.dataset.plugin = plugin
  style.textContent = css
  document.head.append(style)
  return () => { style.remove() }
}

/**
 * Save what is open when the page is closed, and when the plugin is stopped.
 * @param key - where the browser keeps what can no longer be saved when the page is closed. The next page with the same
 *   key saves it. Without one, that is lost.
 */
export function saveOnLeave(documents: OpenDocuments, key?: string): () => void {
  const save = (): void => { documents.flushAll() }
  const leave = (): void => {
    if (key !== undefined) keep(key, documents.unsaved())
    save()
  }
  // From here on this page has it, and keeps it again if it is still not saved in the end.
  if (key !== undefined) for (const [path, unsaved] of takeKept(key)) documents.resume(path, unsaved)
  window.addEventListener('pagehide', leave)
  return () => {
    window.removeEventListener('pagehide', leave)
    save()
  }
}

function keep(key: string, unsaved: readonly [string, Unsaved][]): void {
  if (unsaved.length === 0) return
  // Other tabs may have left something as well.
  const all = new Map([...kept(key), ...unsaved])
  // Without room for it, there is nothing else to be done.
  try { localStorage.setItem(key, JSON.stringify([...all])) } catch {}
}

function takeKept(key: string): readonly [string, Unsaved][] {
  const all = kept(key)
  if (all.length > 0) localStorage.removeItem(key)
  return all
}

function kept(key: string): readonly [string, Unsaved][] {
  try {
    const all = JSON.parse(localStorage.getItem(key) ?? '[]') as unknown
    return Array.isArray(all) ? all.filter(isKept) : []
  } catch {
    // Whatever is there was not written by this.
    return []
  }
}

/** It can be from another version. */
function isKept(value: unknown): value is [string, Unsaved] {
  if (!Array.isArray(value) || typeof value[0] !== 'string') return false
  const { text, base } = (value[1] ?? {}) as Partial<Record<keyof Unsaved, unknown>>
  if (typeof text !== 'string' || base === null) return false
  const disk = base as Partial<Record<keyof DocumentSnapshot, unknown>> | undefined
  return disk === undefined || typeof disk.text === 'string' && typeof disk.version === 'string'
}
