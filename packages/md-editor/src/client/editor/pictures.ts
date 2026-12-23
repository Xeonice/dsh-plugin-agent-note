/** Puts pictures into a document. Until the Host has stored them, their place in the text is held by a mark of its own. */
import { Extension, type AnyExtension } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { Fragment, type Node } from '@tiptap/pm/model'
import { Plugin, PluginKey, Selection, TextSelection, type Transaction } from '@tiptap/pm/state'
import { insertPoint } from '@tiptap/pm/transform'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Editor } from '@tiptap/react'

/** The pictures of one document, as its editor needs them. */
export interface Pictures {
  /** Where the browser loads an address from, or undefined when it leads to no picture that can be shown. */
  urlOf(address: string): string | undefined
  /** Call `changed` when the picture at an address may have changed, or may be there now. */
  follow(address: string, changed: () => void): () => void
  /** Keep a picture with the document. Without this, there is no way to add any. @returns its address in the document. */
  add?(file: File): Promise<string>
  /** The kinds of file to choose from, as media types. */
  readonly accept?: string
}

type Change = { readonly add: object; readonly at: number } | { readonly remove: object; readonly end: number }

const waiting = new PluginKey<DecorationSet>('md-editor-pictures')

/** Shows where pictures are about to appear. */
export function waitingPictures(label: string): AnyExtension {
  return Extension.create({
    name: 'waitingPictures',
    addProseMirrorPlugins: () => [new Plugin<DecorationSet>({
      key: waiting,
      state: {
        init: () => DecorationSet.empty,
        apply: (tr, set) => {
          const moved = set.map(tr.mapping, tr.doc)
          const change = tr.getMeta(waiting) as Change | undefined
          if (change === undefined) return moved
          const place = (at: number, id: object): Decoration => {
            const mark = (): HTMLElement => {
              const element = document.createElement('span')
              element.className = 'md-editor-waiting'
              element.textContent = label
              return element
            }
            // Before the caret, so that what is typed meanwhile comes after the pictures.
            return Decoration.widget(at, mark, { id, side: -1 })
          }
          if ('add' in change) return moved.add(tr.doc, [place(change.at, change.add)])
          const own = moved.find(undefined, undefined, spec => spec.id === change.remove)
          // Others waiting at the same place were added later, and their pictures come later too.
          const later = own[0] === undefined ? [] : moved.find().filter(({ from, spec }) => from === own[0]!.from && spec.id !== change.remove)
          return moved.remove([...own, ...later]).add(tr.doc, later.map(({ spec }) => place(change.end, spec.id as object)))
        },
      },
      props: { decorations: state => waiting.getState(state) },
    })],
  })
}

/** The pictures each editor is waiting for. They go into the document in the order they were chosen in. */
const queues = new WeakMap<Editor, Promise<unknown>>()

/**
 * Store pictures and put them where `at` is by then, or in place of the selection, all in one step to undo.
 * @param leave - takes the document with its pictures when its editor has been closed meanwhile.
 * @returns why some of them could not be added.
 */
export async function placePictures(
  editor: Editor, files: readonly File[], at: number | 'selection', pictures: Pictures, leave: (doc: Node) => void,
): Promise<unknown[]> {
  const id = {}
  editor.view.dispatch(editor.state.tr.setMeta(waiting, { add: id, at: at === 'selection' ? editor.state.selection.to : at } satisfies Change))
  const stored = Promise.allSettled(files.map(file => pictures.add!(file)))
  const turn = (queues.get(editor) ?? Promise.resolve()).then(() => stored)
  queues.set(editor, turn)
  const results = await turn
  const { state } = editor
  const tr = closeHistory(state.tr)
  const nodes = results.flatMap((result, index) => result.status === 'rejected' ? []
    : [state.schema.nodes.image!.create({ src: result.value, alt: describe(files[index]!.name) })])
  // Someone else may have replaced the text around it meanwhile.
  const place = waiting.getState(state)?.find(undefined, undefined, spec => spec.id === id)[0]?.from ?? state.selection.from
  let end = place
  if (nodes.length > 0) {
    // Only what is still selected: nothing is lost when a picture is refused, or when the user went on writing.
    const replaces = at === 'selection' && !state.selection.empty && state.selection.to === place
    const start = replaces ? tr.deleteSelection().selection.from : place
    // Writing goes on behind the pictures, unless the user went elsewhere.
    const follows = Selection.near(tr.doc.resolve(start)).eq(tr.selection)
    end = insertPictures(tr, start, nodes)
    if (follows) tr.setSelection(TextSelection.create(tr.doc, end)).scrollIntoView()
  }
  if (!editor.isDestroyed) editor.view.dispatch(tr.setMeta(waiting, { remove: id, end } satisfies Change))
  else if (nodes.length > 0) leave(tr.doc)
  return results.flatMap(result => result.status === 'rejected' ? [result.reason as unknown] : [])
}

/**
 * Pictures go into running text, but get a line of their own below a heading or code.
 * @returns the place behind them.
 */
export function insertPictures(tr: Transaction, at: number, pictures: readonly Node[]): number {
  const { paragraph } = tr.doc.type.schema.nodes
  const $at = tr.doc.resolve(at)
  if ($at.parent.type === paragraph) {
    tr.insert(at, Fragment.from(pictures))
    return at + pictures.length
  }
  const below = $at.depth === 0 ? at : $at.after(1)
  const from = insertPoint(tr.doc, $at.parent.isTextblock ? $at.after() : at, paragraph!) ?? below
  tr.insert(from, paragraph!.create(null, Fragment.from(pictures)))
  return from + 1 + pictures.length
}

/** Where to put what was dropped at a place in a document: a table cell holds one paragraph, and nothing beside it. */
export function dropPlace(doc: Node, at: number): number {
  const $at = doc.resolve(at)
  const { tableRole } = $at.parent.type.spec as { tableRole?: string }
  if (tableRole === undefined) return at
  return /cell/.test(tableRole) ? at + ($at.parentOffset === 0 ? 1 : -1) : Selection.near($at).from
}

/** What a file's name says about the picture. */
export function describe(name: string): string {
  const words = plainWords(name.replace(/\.[^.]*$/, ''))
  // Browsers call everything from the clipboard "image.png".
  return words.toLowerCase() === 'image' ? '' : words
}

/** A description without the signs that would end it in Markdown. */
export function plainWords(text: string): string {
  return text.replace(/[[\]\\<>`*&\s\p{Cc}]+/gu, ' ').trim()
}

/** Pictures on the clipboard, unless they only show what is there as text too, as Word and Excel do it. */
export function pastedPictures(data: DataTransfer | null): readonly File[] {
  if (data === null || (data.getData('text/html') !== '' && data.getData('text/plain').trim() !== '')) return []
  return [...data.files].filter(file => file.type.startsWith('image/'))
}
