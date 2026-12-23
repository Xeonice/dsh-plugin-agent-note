/** What a line of a document can be, and what else a document can hold, as both the toolbar and the `/` menu offer it. */
import { isHistoryTransaction } from '@tiptap/pm/history'
import type { Node, ResolvedPos } from '@tiptap/pm/model'
import { NodeSelection, Selection, TextSelection, type Transaction } from '@tiptap/pm/state'
import { liftTarget } from '@tiptap/pm/transform'
import type { Editor } from '@tiptap/react'
import type { SuggestionMatch } from '@tiptap/suggestion'
import { en, zh, type EditorKey } from '../locales.ts'

export type Commands = ReturnType<Editor['chain']>

export interface Block {
  /** Key of its name. */
  readonly id: EditorKey
  /** The Markdown that makes the same when typed at the start of a line. */
  readonly typed?: string
  /** What else people may look for it by, with the pinyin of its name in full and by initials. */
  readonly words: string
  /** The node it wraps lines in, for a list. Applying it again takes the line out. */
  readonly list?: string
  /** Absent for a picture, because the user has to choose one first. */
  readonly apply?: (chain: Commands) => Commands
}

/** In menu order. Styles start from plain text, so they replace each other. */
export const BLOCKS: readonly Block[] = [
  { id: 'style.heading1', typed: '#', words: 'h1 heading biaoti bt', apply: chain => chain.clearNodes().setHeading({ level: 1 }) },
  { id: 'style.heading2', typed: '##', words: 'h2 heading xiaobiaoti xbt', apply: chain => chain.clearNodes().setHeading({ level: 2 }) },
  { id: 'style.heading3', typed: '###', words: 'h3 heading fubiaoti fbt', apply: chain => chain.clearNodes().setHeading({ level: 3 }) },
  { id: 'style.text', words: 'text paragraph zhengwen zw', apply: chain => chain.clearNodes() },
  { id: 'tool.tasks', typed: '[ ]', words: 'todo task heduiqingdan qingdan hdqd qd', list: 'taskList', apply: chain => chain.toggleTaskList() },
  { id: 'tool.bullets', typed: '-', words: 'ul xiangmufuhao liebiao xmfh lb', list: 'bulletList', apply: chain => chain.toggleBulletList() },
  { id: 'tool.numbers', typed: '1.', words: 'ol bianhao liebiao bh lb', list: 'orderedList', apply: chain => chain.toggleOrderedList() },
  { id: 'style.quote', typed: '>', words: 'blockquote yinyong yy', apply: chain => chain.clearNodes().setBlockquote() },
  { id: 'style.code', typed: '```', words: 'pre daimakuai dmk', apply: chain => chain.clearNodes().setCodeBlock() },
  { id: 'tool.table', words: 'biaoge bg', apply: chain => belowItem(chain).insertTable({ rows: 3, cols: 3, withHeaderRow: true }) },
  { id: 'tool.image', words: 'image img photo tupian tp' },
  { id: 'tool.divider', typed: '---', words: 'hr rule line fengexian fgx', apply: chain => intoText(belowItem(chain).setHorizontalRule()) },
]

/**
 * Goes below the list item at the caret, out of the list, as pressing Enter twice does: Markdown reads a table or a
 * rule badly beside a bullet.
 */
function belowItem(chain: Commands): Commands {
  return chain.command(({ tr }) => {
    const itemDepth = (): number => {
      const { $from } = tr.selection
      let depth = $from.depth
      while (depth > 0 && !isItem($from.node(depth))) depth -= 1
      return depth
    }
    const wayOut = (): number | null => {
      const line = tr.selection.$from.blockRange()
      return line === null || itemDepth() === 0 ? null : liftTarget(line)
    }
    const { $from } = tr.selection
    if (itemDepth() > 0 && ($from.parent.content.size > 0 || wayOut() === null)) {
      const end = $from.after(itemDepth())
      tr.insert(end, $from.node(itemDepth()).type.createAndFill()!)
      tr.setSelection(TextSelection.near(tr.doc.resolve(end + 1)))
    }
    // Each round leaves one list, as long as what is left of it can stand alone.
    for (let depth = wayOut(); depth !== null; depth = wayOut()) tr.lift(tr.selection.$from.blockRange()!, depth)
    return true
  })
}

/** Tiptap leaves a list or table that follows a new rule selected, so that typing on would replace it. */
function intoText(chain: Commands): Commands {
  return chain.command(({ tr }) => {
    const text = tr.selection instanceof NodeSelection ? Selection.findFrom(tr.selection.$from, 1, true) : null
    if (text !== null) tr.setSelection(text)
    return true
  })
}

export const isItem = (node: Node): boolean => node.type.name === 'listItem' || node.type.name === 'taskItem'

/** Whether the line at the caret is in such a list, whatever that list is in. */
export function isAlready({ list }: Block, $caret: ResolvedPos): boolean {
  let depth = $caret.depth
  while (depth > 0 && !$caret.node(depth).type.name.endsWith('List')) depth -= 1
  return list !== undefined && $caret.node(depth).type.name === list
}

/** The blocks a query names, by a part of the Chinese name or the start of any other word. */
export function blocksFor(query: string, { inTable = false, hasPictures = true } = {}): readonly Block[] {
  return BLOCKS.filter(({ id, words, apply }) =>
    // One line of Markdown holds a whole table row, so there is no room for a block in it.
    (apply === undefined ? hasPictures : !inTable)
    && (zh[id].includes(query) || `${en[id]} ${words}`.toLowerCase().split(' ').some(word => word.startsWith(query))))
}

/**
 * The `/` before the caret and what is typed after it. It opens the menu at the start of a line or after a space, as
 * a `/` between words is just that. Chinese keyboards write `、` with the same key, and no line starts with one.
 * @param composing - whether an input method is still spelling the word, with spaces or apostrophes as in `tu pian`.
 */
export function slashAt($caret: ResolvedPos, composing: boolean): SuggestionMatch {
  const before = $caret.parent.textBetween(0, $caret.parentOffset, undefined, '\uFFFC')
  const typed = composing ? '((?!\\s)[^/、]*)' : '([^\\s/、]*)'
  const match = new RegExp(`(?:(?<=^|[\\s\\uFFFC])[/／]|^、)${typed}$`).exec(before)
  if (match === null) return null
  return {
    range: { from: $caret.pos - match[0].length, to: $caret.pos },
    query: match[1]!.replace(/[\s'’]/g, '').toLowerCase(),
    text: match[0],
  }
}

/** Whether the user has just written something, rather than moved the caret, pasted or undone. */
export function isTyping(transaction: Transaction): boolean {
  // Tiptap may add to what was typed, such as a last line.
  const typed = (transaction.getMeta('appendedTransaction') as Transaction | undefined) ?? transaction
  return typed.docChanged && typed.getMeta('uiEvent') === undefined && typed.getMeta('addToHistory') !== false && !isHistoryTransaction(typed)
}
