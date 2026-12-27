/** What nobody has edited stays as it was written, whatever is taken back and undone in between. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Editor } from '@tiptap/core'
import { openWith } from '../../../test-setup/remarks.ts'
import { find } from '../../../test-setup/editor.ts'
import { Remarks } from '../comments-and-changes/remarks.ts'
import { LoadedText } from './loaded.ts'

const PLAN = '计划\n===\n\n* 每天  看日志\n* 出错就回滚\n\n周末不动。\n\n__不要__ 在周五发布\n'
const TABLE = '|步骤|负责人|\n|:-|-|\n|构建|小王|\n'
const DONE = PLAN.replace('周末', `${TABLE}\n周末`)

/** A text that others have changed, open in an editor that writes it down after each step. */
function opened() {
  const remarks = new Remarks()
  const { editor, theirs } = openWith(remarks, PLAN)
  theirs(DONE, PLAN)
  const loaded = new LoadedText(DONE, editor.schema)
  return {
    editor, loaded, remarks,
    text: () => loaded.edit(editor.state.doc, remarks.original),
    type: (words: string, text: string): void => { typeBehind(editor, words, text) },
    /** The Host has told what the text would be without the changes. */
    compare: (before: string): void => { remarks.compare(before) },
  }
}

const typeBehind = ({ view, state }: Editor, words: string, text: string): void => { view.dispatch(state.tr.insertText(text, find(state.doc, words) + words.length)) }

test('what others wrote comes back as they wrote it, also when the user has written something elsewhere before', () => {
  const { compare, editor, loaded, remarks, text, type } = opened()
  type('周末不动', '，除非出错')
  const typed = DONE.replace('不动', '不动，除非出错')
  assert.equal(text(), typed)
  const before = PLAN.replace('不动', '不动，除非出错')
  compare(before)
  remarks.revert()
  assert.equal(text(), before)
  for (let times = 0; times < 3; times += 1) {
    editor.commands.undo()
    assert.equal(text(), typed)
    editor.commands.redo()
    assert.equal(text(), before)
  }
  assert.equal(loaded.text, before)
})

test('an undo of all there was leads to what was loaded, to the letter', () => {
  const { compare, editor, remarks, text, type } = opened()
  type('在周五发布', '，切记')
  const typed = text()
  // The editor has a way of its own to write what is edited.
  assert.match(typed, /\*\*不要\*\* 在周五发布，切记/)
  compare(typed.replace(`${TABLE}\n`, ''))
  remarks.revert()
  assert.equal(text(), typed.replace(`${TABLE}\n`, ''))
  editor.commands.undo()
  assert.equal(text(), typed)
  editor.commands.undo()
  assert.equal(text(), DONE)
})
