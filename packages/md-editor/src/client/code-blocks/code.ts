/** Working in code blocks: the line that opens one, the keys inside it, and code copied from a code editor. */
import { Extension } from '@tiptap/core'
import { chainCommands } from '@tiptap/pm/commands'
import { closeHistory } from '@tiptap/pm/history'
import { Fragment, Slice, type Node } from '@tiptap/pm/model'
import { Plugin, TextSelection, type Command, type Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { isItem } from '../menus/blocks.ts'

/**
 * An opening fence and its info string, as CommonMark has them. Chinese keyboards write `·` and `～` with the keys of
 * the two signs. A line may start with `···` as an ellipsis too, so what follows that has to look like a language.
 */
const OPENING = /^ {0,3}(?:(?:`{3,}|[~～]{3,})([^`]*)|·{3} *([\w+#.-]+(?: [^`]*)?)?)$/
const CLOSING = /^ {0,3}(?:`{3,}|[~～]{3,}|·{3})[ \t]*$/

/**
 * Make the opening fence before the caret a code block. It may be on any line of a paragraph, as in a file.
 * @param isEnough whether to do so for this info string. A space may be the end of it, or only of its first word.
 */
export const openFence = (isEnough: (info: string) => boolean = () => true): Command => (state, dispatch) => {
  const { $cursor } = state.selection as TextSelection
  if (!$cursor || $cursor.parent.type.spec.code === true) return false
  const { parent, parentOffset } = $cursor
  const textOf = (from: number, to: number): string => parent.textBetween(from, to, undefined, node => node.type.name === 'hardBreak' ? '\n' : '\uFFFC')
  const before = textOf(0, parentOffset)
  const line = before.lastIndexOf('\n') + 1
  const match = OPENING.exec(before.slice(line))
  const rest = textOf(parentOffset, parent.content.size)
  // Code has no pictures, and three backticks that are shown as code are no fence.
  if (match === null || rest.includes('\uFFFC') || parent.rangeHasMark(line, parentOffset, state.schema.marks.code!)) return false
  const info = (match[1] ?? match[2] ?? '').trim()
  if (!isEnough(info)) return false
  const tr = closeHistory(state.tr)
  const start = placeCode(tr, line === 0 ? null : parent.cut(0, line - 1), codeOf(state.schema, info, rest), null)
  if (start === undefined) return false
  dispatch?.(tr.setSelection(TextSelection.create(tr.doc, start)).scrollIntoView())
  return true
}

const codeOf = (schema: Node['type']['schema'], language: string, code: string): Node =>
  schema.nodes.codeBlock!.create({ language: language || null }, code === '' ? null : schema.text(code))

/** Replace the line at the caret by these. @returns where the code starts, or undefined where none can be. */
function placeCode(tr: Transaction, above: Node | null, code: Node, below: Node | null): number | undefined {
  const { $from } = tr.selection
  const [around, index, start] = [$from.node(-1), $from.index(-1), $from.before()]
  const fits = (nodes: readonly Node[]): boolean => around.canReplace(index, index + 1, Fragment.from(nodes))
  let lead = above === null ? [] : [above]
  const tail = below === null ? [code] : [code, below]
  // A list item starts with a line of text. A table cell holds nothing else.
  if (!fits([...lead, ...tail])) lead = [tr.doc.type.schema.nodes.paragraph!.create(), ...lead]
  if (!fits([...lead, ...tail])) return undefined
  tr.replaceWith(start, $from.after(), [...lead, ...tail])
  return start + lead.reduce((size, node) => size + node.nodeSize, 0) + 1
}

/** Enter at the end of the code, behind a closing fence or two empty lines, goes on below the block. */
export const closeCode: Command = (state, dispatch) => {
  const { $cursor } = state.selection as TextSelection
  if ($cursor?.parent.type.name !== 'codeBlock' || $cursor.parentOffset < $cursor.parent.content.size) return false
  const end = /\n[ \t]*\n[ \t]*$/.exec($cursor.parent.textContent)?.[0] ?? closingFence($cursor.parent.textContent)
  if (end === undefined) return false
  const tr = closeHistory(state.tr).delete($cursor.pos - end.length, $cursor.pos)
  const below = tr.selection.$from.after()
  const next = tr.doc.nodeAt(below)
  if (next?.type.name !== 'paragraph' || next.content.size > 0) tr.insert(below, state.schema.nodes.paragraph!.create())
  dispatch?.(tr.setSelection(TextSelection.create(tr.doc, below + 1)).scrollIntoView())
  return true
}

/** The last line, if it is a closing fence of this block and not of one in the code, which may be Markdown itself. */
function closingFence(code: string): string | undefined {
  const lines = code.split('\n')
  const last = lines.pop()!
  return CLOSING.test(last) && lines.filter(line => /^ {0,3}(?:`{3}|~{3})/.test(line)).length % 2 === 0 ? code.slice(lines.join('\n').length) : undefined
}

/** A new line is indented like the one before it, and leaves no spaces on an empty one. */
export const nextLine: Command = (state, dispatch) => {
  const { $from, $to } = state.selection
  if ($from.parent.type.spec.code !== true || !$from.sameParent($to)) return false
  const line = /[^\n]*$/.exec($from.parent.textContent.slice(0, $from.parentOffset))![0]
  const indent = /^[ \t]*/.exec(line)![0]
  dispatch?.(state.tr.insertText(`\n${indent}`, $from.pos - (line === indent ? line.length : 0), $to.pos).scrollIntoView())
  return true
}

/** One step of indentation as this code has it: a tab, or as many spaces as its least indented line, up to four. */
function stepOf(code: string): string {
  const steps: string[] = code.match(/^(?:\t| {2,4}(?=\S))/gm) ?? []
  return steps.includes('\t') ? '\t' : ' '.repeat(Math.min(...steps.map(step => step.length), ...steps.length === 0 ? [4] : []))
}

/** Tab in code: to the next stop at a caret, or one step for all lines of a selection. */
export const indent = (back: boolean): Command => (state, dispatch) => {
  const { $from, $to, empty } = state.selection
  if ($from.parent.type.spec.code !== true || !$from.sameParent($to)) return false
  const code = $from.parent.textContent
  const step = stepOf(code)
  const first = code.slice(0, $from.parentOffset).lastIndexOf('\n') + 1
  const { tr } = state
  if (empty && !back) tr.insertText(step === '\t' ? step : ' '.repeat(step.length - ($from.parentOffset - first) % step.length))
  else {
    for (const { index, 0: line } of code.slice(0, $to.parentOffset).matchAll(/^.*$/gm)) {
      // A selection of whole lines ends at the start of the next one.
      if (index < first || (!empty && index === $to.parentOffset)) continue
      const at = tr.mapping.map($from.start() + index)
      const spaces = back ? /^(?:\t| *)/.exec(code.slice(index, index + step.length))![0].length : 0
      if (back) tr.delete(at, at + spaces)
      else if (line !== '') tr.insertText(step, at)
    }
  }
  if (tr.docChanged) dispatch?.(tr.scrollIntoView())
  return true
}

/** Backspace in an empty block makes it a line of text where it is. Tiptap would take it out of its list or quote. */
export const emptyToText: Command = (state, dispatch) => {
  const { $cursor } = state.selection as TextSelection
  if ($cursor?.parent.type.name !== 'codeBlock' || $cursor.parent.content.size > 0) return false
  const [around, index, start] = [$cursor.node(-1), $cursor.index(-1), $cursor.before()]
  const { tr } = state
  // The empty line an item has before its code is that line already.
  if (isItem(around) && index === 1 && around.firstChild!.content.size === 0) tr.delete(start, $cursor.after()).setSelection(TextSelection.create(tr.doc, start - 1))
  else tr.setNodeMarkup(start, state.schema.nodes.paragraph)
  dispatch?.(tr.scrollIntoView())
  return true
}

/** Select the code first. Asked for again, everything. */
export const selectCode: Command = (state, dispatch) => {
  const { $from, $to } = state.selection
  if ($from.parent.type.spec.code !== true || !$from.sameParent($to) || $to.pos - $from.pos === $from.parent.content.size) return false
  dispatch?.(state.tr.setSelection(TextSelection.create(state.doc, $from.start(), $from.end())))
  return true
}

/** What VS Code calls some languages, and what everyone else does. */
const LANGUAGES: Partial<Record<string, string>> = { javascriptreact: 'jsx', typescriptreact: 'tsx', shellscript: 'sh' }

/** Code copied from VS Code. */
export const pasteCode = (pasted: string, mode: string): Command => (state, dispatch) =>
  pasteBlock(codeOf(state.schema, LANGUAGES[mode] ?? mode, pasted.replace(/\r\n?/g, '\n').replace(/\n$/, '')))(state, dispatch)

/** Code from elsewhere: a block of its own, or in the middle of a text a part of that, letter for letter. */
export const pasteBlock = (block: Node): Command => (state, dispatch) => {
  const code = block.textContent
  const tr = state.tr.deleteSelection()
  const { parent, parentOffset } = tr.selection.$from
  if (!parent.isTextblock) return false
  if (!code.includes('\n') && parent.content.size > 0) tr.insertText(code)
  else {
    const start = placeCode(tr,
      parentOffset === 0 ? null : parent.cut(0, parentOffset),
      block,
      parentOffset === parent.content.size ? null : parent.cut(parentOffset))
    if (start === undefined) return false
    tr.setSelection(TextSelection.create(tr.doc, start + code.length))
  }
  dispatch?.(tr.setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView())
  return true
}

/** Copy a block as Cmd+C does, for documents with its language. @returns whether the browser did, which some only do for a selection. */
export function copyBlock(view: EditorView, block: Node): boolean {
  const { dom } = view.serializeForClipboard(Slice.maxOpen(Fragment.from(block)))
  const write = (event: ClipboardEvent): void => {
    event.preventDefault()
    // The editor would copy what is selected.
    event.stopImmediatePropagation()
    event.clipboardData!.setData('text/html', dom.innerHTML)
    event.clipboardData!.setData('text/plain', block.textContent)
  }
  document.addEventListener('copy', write, true)
  const isCopied = document.execCommand('copy')
  document.removeEventListener('copy', write, true)
  return isCopied
}

/** The info string for a `pre` from the clipboard: our own, or the language as highlight.js, Prism, GitHub and MDN say it. */
export function infoOf(pre: HTMLElement): string | null {
  const own = pre.getAttribute('data-language')
  if (own) return own
  for (const element of [pre.querySelector('code'), pre, pre.parentElement]) {
    const found = /(?:^|\s)(?:lang(?:uage)?-|highlight-(?:source|text)-(?:html-(?!basic))?|brush:\s*)([^\s;-]+)/.exec(element?.className ?? '')
    if (found !== null) return found[1]!
  }
  return null
}

export interface CodeKeysOptions {
  /** Whether a space behind this word is the end of an opening fence. */
  isLanguage: (word: string) => boolean
}

export const CodeKeys = Extension.create<CodeKeysOptions>({
  name: 'codeKeys',
  addOptions: () => ({ isLanguage: () => false }),
  // Before the same keys in lists and tables, and after those of the `/` menu.
  priority: 900,
  addKeyboardShortcuts() {
    const run = (...commands: Command[]) => (): boolean => chainCommands(...commands)(this.editor.state, this.editor.view.dispatch)
    return {
      Enter: run(openFence(), closeCode, nextLine),
      Space: run(openFence(this.options.isLanguage)),
      'Shift-Enter': run(nextLine),
      Tab: run(indent(false)),
      'Shift-Tab': run(indent(true)),
      Backspace: run(emptyToText),
      'Mod-a': run(selectCode),
    }
  },
  // Tab writes in code, lists and tables, so without this a keyboard would not get out of them.
  addProseMirrorPlugins: () => [new Plugin({ props: { handleDOMEvents: escapeThenTab() } })],
})

/** Escape gives the next Tab to the page, which goes on to the buttons of the block and then to what comes after the document. */
function escapeThenTab(): { keydown: (view: unknown, event: KeyboardEvent) => boolean; mousedown: () => boolean; blur: () => boolean } {
  let isLeaving = false
  return {
    keydown: (_view, event) => {
      if (event.key === 'Tab') return isLeaving
      if (event.key !== 'Shift') isLeaving = event.key === 'Escape' && !event.isComposing
      return false
    },
    mousedown: () => isLeaving = false,
    blur: () => isLeaving = false,
  }
}
