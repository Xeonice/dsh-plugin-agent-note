/** What the page still has after a reload of the browser tab. */

/** @returns what this browser tab still has after a reload. */
export function recall<T>(key: string): readonly [string, T][] {
  try {
    return 'sessionStorage' in globalThis ? [...JSON.parse(sessionStorage.getItem(key) ?? '[]') as [string, T][]] : []
  } catch {
    // Whatever is there was not written by this.
    return []
  }
}

export function remember(key: string, kept: ReadonlyMap<string, unknown>): void {
  // Without room for it, it is still there until the page is reloaded.
  try { sessionStorage.setItem(key, JSON.stringify([...kept])) } catch {}
}
