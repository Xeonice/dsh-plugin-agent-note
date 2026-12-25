/** An editor without a page, places in its document, and random numbers that can be repeated, for tests. */
import assert from 'node:assert/strict'
import type { Editor } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'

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

/** Where `text` starts in a document. */
export function find(doc: Node, text: string): number {
  let found: number | undefined
  doc.descendants((node, position) => { if (node.isText && node.text!.includes(text)) found ??= position + node.text!.indexOf(text) })
  assert.ok(found !== undefined, text)
  return found
}
