/** Puts the stylesheet of a plugin into the page. */

/** @returns what takes it out again. */
export function addStyles(plugin: string, css: string): () => void {
  const style = document.createElement('style')
  style.dataset.plugin = plugin
  style.textContent = css
  document.head.append(style)
  return () => { style.remove() }
}
