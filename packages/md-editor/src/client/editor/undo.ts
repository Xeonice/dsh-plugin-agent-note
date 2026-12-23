/**
 * Undo that never takes away what someone else wrote. A step is taken back as a whole: an item the user added would go
 * together with one an agent put above it since. So undo ends before the first step that would do that.
 */
import type { Editor } from '@tiptap/core'
import { UndoRedo } from '@tiptap/extensions'
import { closeHistory, isHistoryTransaction, undo, undoDepth } from '@tiptap/pm/history'
import type { Node } from '@tiptap/pm/model'
import { Plugin, type EditorState, type Transaction } from '@tiptap/pm/state'
import type { StepMap } from '@tiptap/pm/transform'

interface CarefulStorage {
  /** How many of the oldest steps stay. */
  floor: number
  /** How many there are. */
  depth: number
  plugins: readonly Plugin[]
}

declare module '@tiptap/core' {
  interface Storage {
    undoRedo: CarefulStorage
  }
}

interface Range {
  readonly from: number
  readonly to: number
}

export const CarefulUndo = UndoRedo.extend<{ depth: number; newGroupDelay: number }, CarefulStorage>({
  addStorage: () => ({ floor: 0, depth: 0, plugins: [] }),
  addCommands() {
    return { ...this.parent?.(), undo: () => ({ state, dispatch }) => undoDepth(state) > this.storage.floor && undo(state, dispatch) }
  },
  onTransaction({ transaction }) {
    const { doc } = this.editor.state
    const depth = undoDepth(this.editor.state)
    const gone = this.storage.depth + 1 - depth
    // Of more than a hundred steps the oldest twenty are dropped now and then, when one is added. An undo takes one.
    if (gone > 2) this.storage.floor = Math.max(0, this.storage.floor - gone)
    this.storage.depth = depth
    // A step whose text someone else has removed since does nothing. The user asked for one that does something.
    if (isHistoryTransaction(transaction) && transaction.before.eq(doc)) this.editor.commands[gone > 1 ? 'undo' : 'redo']()
  },
  addProseMirrorPlugins() {
    // The Edit menu of a browser asks the history plugin itself.
    const fromMenu = new Plugin({
      props: {
        handleDOMEvents: {
          beforeinput: (_view, event) => {
            if (event.inputType !== 'historyUndo') return false
            event.preventDefault()
            return this.editor.commands.undo() || true
          },
        },
      },
    })
    this.storage.plugins = this.parent?.() ?? []
    return [fromMenu, ...this.storage.plugins]
  },
})

/** Show a change that is not the user's. */
export function dispatchTheirs(editor: Editor, tr: Transaction): void {
  tr.setMeta('addToHistory', false)
  // What the user types next is a step of its own, even right after typing before the change. A word in the making is one.
  if (!editor.view.composing) closeHistory(tr)
  const storage = editor.storage.undoRedo
  // Before the change is shown: the toolbar then asks whether there is anything to undo. The other plugins would only take time.
  storage.floor = floorFor(editor.state.reconfigure({ plugins: storage.plugins }).apply(tr), tr, storage.floor)
  editor.view.dispatch(tr)
}

/** Go back step by step from `state`, and see which one takes text away that `theirs` brought. */
function floorFor(state: EditorState, theirs: Transaction, floor: number): number {
  let ranges = theirs.mapping.maps.flatMap((map, at) => {
    const found: Range[] = []
    map.forEach((start, end, from, to) => {
      // The user's own text may come back in another form: an address they typed is a link in the file.
      if (wordsIn(theirs.docs[at]!, start, end) !== wordsIn(theirs.docs[at + 1] ?? theirs.doc, from, to)) found.push({ from, to })
    })
    return found.map(({ from, to }) => ({ from: theirs.mapping.slice(at + 1).map(from, -1), to: theirs.mapping.slice(at + 1).map(to, 1) }))
  })
  for (let depth = undoDepth(state); depth > floor && ranges.length > 0; depth = undoDepth(state)) {
    let steps: readonly Transaction[] = []
    undo(state, (tr) => { ({ state, transactions: steps } = state.applyTransaction(tr)) })
    for (const tr of steps) {
      for (const [at, map] of tr.mapping.maps.entries()) {
        if (ranges.some(range => takes(map, tr.docs[at]!, range))) return depth
        ranges = ranges.map(({ from, to }) => ({ from: map.map(from, 1), to: map.map(to, -1) })).filter(({ from, to }) => from < to)
      }
    }
  }
  return floor
}

/** Whether a step removes any text, or a picture, from a range. */
function takes(map: StepMap, doc: Node, range: Range): boolean {
  let isTaken = false
  map.forEach((start, end) => {
    const [from, to] = [Math.max(start, range.from), Math.min(end, range.to)]
    isTaken ||= from < to && wordsIn(doc, from, to) !== ''
  })
  return isTaken
}

/** The text of a part of a document, with what says which one it is for a picture or a footnote. */
const wordsIn = (doc: Node, from: number, to: number): string => doc.textBetween(from, to, '', leaf => leaf.type.name === 'hardBreak' ? '\n' : `\uFFFC${Object.values(leaf.attrs).filter(Boolean).join(' ')}`)
