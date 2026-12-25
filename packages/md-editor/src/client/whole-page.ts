/** What a plugin with an editor does to the page as a whole. Both return how to undo it. */
import type { OpenDocuments } from './open-file/document.ts'

export function addStyles(plugin: string, css: string): () => void {
  const style = document.createElement('style')
  style.dataset.plugin = plugin
  style.textContent = css
  document.head.append(style)
  return () => { style.remove() }
}

/** Save what is open when the page is closed, and when the plugin is stopped. */
export function saveOnLeave(documents: OpenDocuments): () => void {
  const save = (): void => { documents.flushAll() }
  window.addEventListener('pagehide', save)
  return () => {
    window.removeEventListener('pagehide', save)
    save()
  }
}
