/** Helpers of several tests. */
import type { Editor } from '@tiptap/core'

/** An editor without a page lacks its plugins: Tiptap adds them, such as the undo history, only once an editor is on a page. */
export function withPlugins(editor: Editor): void {
  editor.view.updateState(editor.state.reconfigure({ plugins: editor.extensionManager.plugins }))
}

/** Repeatable random numbers. */
export function randomFrom(seed: number): () => number {
  return () => {
    seed = seed + 0x6D2B79F5 | 0
    let mixed = Math.imul(seed ^ seed >>> 15, 1 | seed)
    mixed = mixed + Math.imul(mixed ^ mixed >>> 7, 61 | mixed) ^ mixed
    return ((mixed ^ mixed >>> 14) >>> 0) / 4294967296
  }
}
