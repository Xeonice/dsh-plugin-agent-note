/** The `/` menu: where it opens, and what it finds. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Editor } from '@tiptap/core'
import { undo } from '@tiptap/pm/history'
import { TextSelection, type Transaction } from '@tiptap/pm/state'
import { BLOCKS, blocksFor, isAlready, isTyping, slashAt, type Commands } from '../src/client/editor/blocks.ts'
import { MarkdownDoc } from '../src/client/editor/markdown.ts'
import { editorExtensions } from '../src/client/editor/schema.ts'
import { withPlugins } from './editor.ts'

/** What the menu is asked for with the caret at the end of a one-line document. */
function queryAt(source: string, composing = false): string | undefined {
  const { doc } = new MarkdownDoc(source)
  const match = slashAt(doc.resolve(doc.content.size - 1), composing)
  if (match === null) return undefined
  assert.equal(doc.textBetween(match.range.from, match.range.to), match.text)
  return match.query
}

test('the menu opens at the start of a line or after a space', () => {
  const cases: [string, string | undefined][] = [
    ['/', ''], ['/ta', 'ta'], ['/图片', '图片'], ['文字 /H1', 'h1'], ['／表', '表'], ['# /table', 'table'], ['![](https://a.b/c.png)/', ''],
    ['是/否', undefined], ['a/b', undefined], ['https://a.b/c', undefined], ['/usr/bin', undefined], ['/ta x', undefined], ['**粗**/', undefined], ['1/', undefined],
    ['、', ''], ['、图', '图'], ['甲、', undefined], ['甲 、乙', undefined],
  ]
  for (const [source, query] of cases) assert.equal(queryAt(source), query, source)
})

test('a word still being spelled narrows the menu too', () => {
  assert.deepEqual([queryAt('/tu pian', true), queryAt('/biao\'ti', true), queryAt('/ tu', true), queryAt('/tu pian')], ['tupian', 'biaoti', undefined, undefined])
})

test('blocks are found by name in both languages, by pinyin and by the usual short names', () => {
  const found = (query: string, inTable = false): string => blocksFor(query, { inTable }).map(({ id }) => id.split('.')[1]).join()
  assert.equal(found(''), BLOCKS.map(({ id }) => id.split('.')[1]).join())
  for (const [query, ids] of [
    ['图', 'image'], ['tupian', 'image'], ['tp', 'image'], ['image', 'image'], ['pic', 'image'], ['h2', 'heading2'], ['heading', 'heading1,heading2,heading3'], ['标题', 'heading1,heading2,heading3'],
    ['清单', 'tasks'], ['todo', 'tasks'], ['列表', 'bullets,numbers'], ['表格', 'table'], ['quote', 'quote'], ['代码', 'code'], ['hr', 'divider'], ['zzz', ''],
  ] as const) assert.equal(found(query), ids, query)
  assert.deepEqual([found('', true), found('表', true)], ['image', ''])
  assert.deepEqual([blocksFor('图', { hasPictures: false }), blocksFor('', { hasPictures: false }).length], [[], BLOCKS.length - 1])
})

test('only typing opens the menu, not a caret that passes a path', () => {
  const editor = new Editor({ element: null, extensions: editorExtensions, content: new MarkdownDoc('/usr/bin\n').doc.toJSON() })
  withPlugins(editor)
  const seen: Transaction[] = []
  editor.on('transaction', ({ transaction }) => { seen.push(transaction) })
  const last = (act: () => void): boolean => { act(); return isTyping(seen.at(-1)!) }
  assert.equal(last(() => { editor.commands.setTextSelection(2) }), false)
  assert.equal(last(() => { editor.view.dispatch(editor.state.tr.insertText('u')) }), true)
  assert.equal(last(() => { undo(editor.state, editor.view.dispatch) }), false)
  assert.equal(last(() => { editor.view.dispatch(editor.state.tr.insertText('/ta').setMeta('uiEvent', 'paste')) }), false)
  // The file changed on disk.
  assert.equal(last(() => { editor.view.dispatch(editor.state.tr.insertText('/ta').setMeta('addToHistory', false)) }), false)
})

test('a list is only entered when the line is not in one of its kind', () => {
  const { doc } = new MarkdownDoc('- [ ] a\n  - b\n\nc\n')
  const inside = (text: string): string => {
    let at = 0
    doc.descendants((node, pos) => { if (node.text === text) at = pos })
    return BLOCKS.filter(block => isAlready(block, TextSelection.create(doc, at).$from)).map(({ id }) => id).join()
  }
  assert.deepEqual(['a', 'b', 'c'].map(inside), ['tool.tasks', 'tool.bullets', ''])
})

/** What a document says after picking a block at the `‸` in it and typing "X", and what it says when it is opened again. */
function pick(id: string, source: string): { text: string; again: string } {
  const editor = new Editor({ element: null, extensions: editorExtensions, content: new MarkdownDoc(source).doc.toJSON() })
  const markdown = new MarkdownDoc(source.replace('‸', ''), editor.schema)
  let at = 0
  editor.state.doc.descendants((node, pos) => { if (node.isText && node.text!.includes('‸')) at = pos + node.text!.indexOf('‸') })
  BLOCKS.find(block => block.id === id)!.apply!(editor.chain().setTextSelection(at + 1).deleteRange({ from: at, to: at + 1 }) as Commands).run()
  editor.view.dispatch(editor.state.tr.replaceSelectionWith(editor.schema.text('X'), false))
  const text = markdown.save(editor.state.doc)
  // Saving everything anew shows whether the text means to a reader what the editor showed.
  const reopened = new MarkdownDoc(text)
  return { text, again: new MarkdownDoc('').save(reopened.doc) }
}

test('a divider and a table go below a list item, and nothing around them is lost', () => {
  const cases: [string, string, string][] = [
    ['甲‸\n\n乙\n', '甲\n\n', 'X乙\n'],
    ['甲‸\n\n- 乙\n', '甲\n\n', '- X乙\n'],
    ['- 甲‸\n- 乙\n', '- 甲\n\n', '- X乙\n'],
    ['- 甲\n- ‸\n- 乙\n', '- 甲\n\n', '- X乙\n'],
    ['- ‸甲\n- 乙\n', '- 甲\n\n', '- X乙\n'],
    ['- [ ] 甲\n- [ ] ‸\n', '- [ ] 甲\n\n', 'X\n'],
    ['- 甲‸\n  - 乙\n', '- 甲\n  - 乙\n\n', 'X\n'],
    ['- 甲\n  - 乙‸\n', '- 甲\n  - 乙\n\n', 'X\n'],
    ['1. 甲\n2. ‸\n', '1. 甲\n\n', 'X\n'],
    ['> - 甲‸\n', '> - 甲\n>\n> ', '>\n> X\n'],
  ]
  for (const [source, before, after] of cases) {
    const divider = pick('tool.divider', source)
    assert.equal(divider.text, `${before}---\n${after.startsWith('>') ? '' : '\n'}${after}`, source)
    assert.equal(divider.again, divider.text, source)
    const table = pick('tool.table', source)
    assert.ok(table.text.startsWith(before.trimEnd()), table.text)
    assert.match(table.text, /\| X +\| +\| +\|/, source)
    assert.equal(table.again, table.text, source)
  }
  // The second half of a list needs its first item, so the rule stays inside. `---` would turn "乙" into a heading.
  const inside = pick('tool.divider', '- 甲\n  - 乙‸\n  - 丙\n')
  assert.deepEqual(inside, { text: '- 甲\n  - 乙\n  ***\n  - X丙\n', again: '- 甲\n  - 乙\n  ***\n  - X丙\n' })
})
