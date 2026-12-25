/** What a comment is on: the text that is selected, and where that text is later. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Editor } from '@tiptap/core'
import { closeHistory, undoDepth } from '@tiptap/pm/history'
import type { Node } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import { DecorationSet, type Decoration } from '@tiptap/pm/view'
import { find, randomFrom, withPlugins } from '../../../test-setup/editor.ts'
import { Notes, markdownOf } from '../../../test-setup/notes.ts'
import { showBlocks } from '../editor/show.ts'
import { dispatchTheirs } from '../editor/undo.ts'
import { MarkdownDoc } from '../markdown/markdown.ts'
import { editorExtensions } from '../markdown/schema.ts'
import { activeComment, anchorOf, comments, commentsAt, commentsIn, findIn, hasText, outdatedComments, placeComments, selectedIn, setActiveComment, setComments, type Comment, type PlacedComment } from './comments.ts'

/** An editor with comments as it is on a page. A comment is called what it is on. */
function opened(source: string, ...on: string[]) {
  let updates = 0
  const editor = new Editor({ element: null, extensions: [...editorExtensions, comments], content: new MarkdownDoc('').doc.toJSON(), onUpdate: () => { updates += 1 } })
  withPlugins(editor)
  let last = new MarkdownDoc(source, editor.schema)
  const show = (text: string): void => {
    last = new MarkdownDoc(text, editor.schema)
    const { tr } = editor.state
    showBlocks(tr, last.doc.children)
    if (tr.docChanged) dispatchTheirs(editor, tr)
  }
  show(source)
  const text = (): string => last.save(editor.state.doc)
  const all = on.map(id => ({ id, anchor: kept(anchorOf(editor.state.doc, placeOf(editor.state.doc, id))!) }))
  setComments(editor, all)
  return {
    editor, text, show, all,
    updates: () => updates,
    /** What someone else does to the file. */
    theirs: (from: string | RegExp, to: string) => { show(text().replace(from, to)) },
    /** What the comments are on, or why they are on nothing. */
    now: () => Object.fromEntries(commentsIn(editor.state).map(comment => [comment.id, saidBy(editor.state.doc, comment)])),
    select: (words: string) => { editor.view.dispatch(selecting(editor, placeOf(editor.state.doc, words))) },
    type: (words: string) => { for (const letter of words) editor.view.dispatch(editor.state.tr.insertText(letter)) },
    /** The next change is a step of its own to undo. */
    pause: () => { editor.view.dispatch(closeHistory(editor.state.tr)) },
    undo: () => editor.commands.undo(),
    redo: () => editor.commands.redo(),
  }
}

/** As it comes back from a file. */
const kept = <Value>(value: Value): Value => JSON.parse(JSON.stringify(value)) as Value

const bare = (text: string): string => text.replace(/\s/g, '')

const selecting = (editor: Editor, { from, to }: { from: number; to: number }) => editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, to))

/** The text of a document with a position for each letter. Two blocks have a `|` between them. */
function lettersIn(doc: Node): { readonly text: string; readonly at: readonly number[] } {
  const [text, at] = [[] as string[], [] as number[]]
  doc.descendants((node, position) => {
    if (node.isTextblock && text.length > 0) { text.push('|'); at.push(position) }
    if (node.isText) for (const [step, letter] of [...node.text!].entries()) { text.push(letter); at.push(position + step) }
    if (node.type.name === 'hardBreak') { text.push('\n'); at.push(position) }
  })
  return { text: text.join(''), at }
}

function placeOf(doc: Node, words: string): { from: number; to: number } {
  const { text, at } = lettersIn(doc)
  const start = text.indexOf(words)
  assert.ok(start !== -1, `${words} in ${text}`)
  return { from: at[start]!, to: at[start + words.length - 1]! + 1 }
}

const said = (doc: Node, from: number, to: number): string => {
  const { text, at } = lettersIn(doc)
  return [...text].filter((_, step) => at[step]! >= from && at[step]! < to).join('')
}

function saidBy(doc: Node, comment: PlacedComment): string {
  if (!('from' in comment)) return `(${comment.state})`
  return `${comment.state === 'changed' ? '~' : ''}${said(doc, comment.from, comment.to)}`
}

/** The pieces of text that are set off, and how. */
function drawn({ state }: Editor): [string, Record<string, string>][] {
  const set = state.plugins.map(plugin => plugin.props.decorations?.call(plugin, state)).find((set): set is DecorationSet =>
    set instanceof DecorationSet && set.find().some(piece => attrsOf(piece).class === 'md-editor-comment')) ?? DecorationSet.empty
  return set.find().sort((a, b) => a.from - b.from).map((piece): [string, Record<string, string>] => {
    const { class: _name, ...rest } = attrsOf(piece)
    return [said(state.doc, piece.from, piece.to), rest]
  })
}

const attrsOf = (piece: Decoration): Record<string, string> => (piece as unknown as { type: { attrs?: Record<string, string> } }).type.attrs ?? {}

const docOf = (text: string): Node => new MarkdownDoc(text).doc

const EVERYTHING = `# 发布计划

先更新**接口文档**，再*跑一遍*测试。第一行\\
第二行接着写。See [the site](https://example.com) and \`npm publish\`.

- 接口
  - [ ] 桌面端的登录
  - [x] 网页版的登录
- 文档

| 事项 | 状态 |
| --- | --- |
| 写测试 | 进行中 |
| 发公告 | 待定 |

> 引用的一句话。

\`\`\`ts
const answer = 42
export default answer
\`\`\`

最后一段[^1]有脚注。

[^1]: 脚注的内容。
`

/** Which block and cell each line of the editor shows. The head of a table is nobody's. */
function lineNumbers(blocks: ReturnType<Notes['note']>): ({ block: number; cell: number } | undefined)[] {
  return blocks.flatMap(({ id, kind, texts }, at) => [
    ...kind === 'row' && blocks[at - 1]?.kind !== 'row' ? [undefined, undefined, undefined] : [], ...texts.map((_, cell) => ({ block: id, cell })),
  ])
}

const textsOf = (blocks: ReturnType<Notes['note']>, id: number): string => blocks.find(block => block.id === id)!.texts.join('|')

const PLAN = `## 步骤

两套队列并行跑两周，对比数量。

先切账单任务，它最容易重放。看板再留两周。
`

test('comments stay on their text in every kind of block, and across blocks', () => {
  const on = [
    '发布计划', '更新接口文档，再跑', '第一行\n第二行', 'the site and npm', '桌面端', '登录|网页版的登录|文', '进行中', '状态|写测试|进行中|发公告', '引用的一句',
    'answer = 42', '42\nexport', '话。|const', '最后一段有脚注', '内容',
  ]
  const { editor, text, theirs, now, all } = opened(EVERYTHING, ...on)
  const same = Object.fromEntries(on.map(words => [words, words]))
  assert.deepEqual(now(), same)
  assert.equal(text(), EVERYTHING)
  theirs(/^/, '第一段是新的。\n\n')
  theirs('- 文档', '- 新的一条\n- 文档')
  theirs('| 写测试', '| 新的一行 | 完成 |\n| 写测试')
  const more = { ...same, '登录|网页版的登录|文': '~登录|网页版的登录|新的一条|文', '状态|写测试|进行中|发公告': '~状态|新的一行|完成|写测试|进行中|发公告' }
  assert.deepEqual(now(), more)
  // The same when they are loaded with the file.
  const again = opened(text())
  setComments(again.editor, all)
  assert.deepEqual(again.now(), more)
  assert.equal(anchorOf(editor.state.doc, { from: 0, to: 0 }), undefined)
})

test('comments that are there before the text find it when it comes', () => {
  const { all } = opened('第一段。\n\n第二段说的是批注。\n', '批注')
  const { editor, show, now } = opened('')
  setComments(editor, all)
  assert.deepEqual(now(), { 批注: '(lost)' })
  show('第一段。\n\n第二段说的是批注。\n')
  assert.deepEqual(now(), { 批注: '批注' })
})

test('typing moves comments along, and belongs to one only when it is inside', () => {
  const { type, select, now, undo, pause } = opened('先跑测试，再发布。\n', '跑测试')
  select('先')
  type('首先')
  assert.deepEqual(now(), { 跑测试: '跑测试' })
  // Right before it, and right behind.
  type('！')
  select('，')
  type('：')
  assert.deepEqual(now(), { 跑测试: '跑测试' })
  pause()
  select('测')
  type('回归测')
  assert.deepEqual(now(), { 跑测试: '~跑回归测试' })
  undo()
  assert.deepEqual(now(), { 跑测试: '跑测试' })
})

test('undo brings a comment back with its text, and redo takes it away again', () => {
  const { select, type, now, undo, redo, pause, editor, text } = opened('先跑测试，再发布 0.3.0 版本。\n\n下一段。\n', '发布 0.3.0', '下一段')
  const remove = (words: string): void => { pause(); select(words); editor.commands.deleteSelection() }
  // All of it, with what is around it.
  remove('再发布 0.3.0 版')
  assert.deepEqual(now(), { '发布 0.3.0': '(lost)', 下一段: '下一段' })
  // Something else meanwhile.
  pause()
  select('先')
  type('首先')
  undo()
  undo()
  assert.deepEqual(now(), { '发布 0.3.0': '发布 0.3.0', 下一段: '下一段' })
  redo()
  assert.deepEqual(now(), { '发布 0.3.0': '(lost)', 下一段: '下一段' })
  undo()
  // Its end, its start, and then the rest.
  remove('3.0 版本')
  assert.equal(now()['发布 0.3.0'], '~发布 0.')
  remove('再发')
  assert.equal(now()['发布 0.3.0'], '~布 0.')
  remove('布 0.')
  assert.equal(now()['发布 0.3.0'], '(lost)')
  undo()
  assert.equal(now()['发布 0.3.0'], '~布 0.')
  undo()
  assert.equal(now()['发布 0.3.0'], '~发布 0.')
  undo()
  assert.equal(now()['发布 0.3.0'], '发布 0.3.0')
  redo()
  assert.equal(now()['发布 0.3.0'], '~发布 0.')
  undo()
  // Across two blocks, which become one.
  remove('版本。|下')
  assert.deepEqual(now(), { '发布 0.3.0': '发布 0.3.0', 下一段: '~一段' })
  undo()
  assert.deepEqual(now(), { '发布 0.3.0': '发布 0.3.0', 下一段: '下一段' })
  assert.equal(text(), '先跑测试，再发布 0.3.0 版本。\n\n下一段。\n')
})

test('undo of a deletion letter by letter brings all of it back', () => {
  const { editor, select, now, undo } = opened('这里有一个很长的词组在中间。\n', '很长的词组')
  select('在')
  for (let left = 7; left > 0; left -= 1) editor.view.dispatch(editor.state.tr.delete(editor.state.selection.from - 1, editor.state.selection.from))
  assert.deepEqual(now(), { 很长的词组: '(lost)' })
  undo()
  assert.deepEqual(now(), { 很长的词组: '很长的词组' })
})

test('the last letters typed again belong to it again', () => {
  const { editor, select, type, now } = opened('先跑测试，再发布。\n', '跑测试')
  select('试')
  editor.commands.deleteSelection()
  assert.deepEqual(now(), { 跑测试: '~跑测' })
  type('试')
  assert.deepEqual(now(), { 跑测试: '跑测试' })
  type('试')
  assert.deepEqual(now(), { 跑测试: '跑测试' })
})

test('the same words typed where a comment was deleted are not its text', () => {
  const { editor, select, type, now } = opened('- 接口：待定\n- 文档：待定\n', '接口：待定|文')
  setComments(editor, [{ id: 'first', anchor: anchorOf(editor.state.doc, { from: placeOf(editor.state.doc, '待定').from, to: placeOf(editor.state.doc, '待定').to })! }])
  assert.deepEqual(now(), { first: '待定' })
  select('接口：待定')
  editor.commands.deleteSelection()
  type('发布：待定')
  assert.match(now().first!, /^\((?:lost|unsure)\)$/)
})

test('a comment goes with its text when that is moved or made another kind of block', () => {
  const { editor, now, select, undo, pause } = opened('第一段说背景。\n\n第二段说批注怎么保存。\n\n第三段说待定的事。\n', '批注怎么保存')
  const cut = placeOf(editor.state.doc, '第二段说批注怎么保存。')
  // Dragged elsewhere.
  const { tr } = editor.state
  const { content } = editor.state.doc.slice(cut.from, cut.to)
  editor.view.dispatch(tr.delete(cut.from, cut.to).insert(tr.mapping.map(placeOf(editor.state.doc, '第三段说待定的事。').to), content).setMeta('uiEvent', 'drop'))
  assert.deepEqual(now(), { 批注怎么保存: '批注怎么保存' })
  undo()
  assert.deepEqual(now(), { 批注怎么保存: '批注怎么保存' })
  // Cut out, and pasted later.
  pause()
  select('第二段说批注怎么保存。')
  editor.view.dispatch(editor.state.tr.deleteSelection().setMeta('uiEvent', 'cut'))
  assert.deepEqual(now(), { 批注怎么保存: '(lost)' })
  select('第一段')
  pause()
  editor.view.dispatch(editor.state.tr.replaceWith(editor.state.selection.from, editor.state.selection.from, content).setMeta('paste', true).setMeta('uiEvent', 'paste'))
  assert.deepEqual(now(), { 批注怎么保存: '批注怎么保存' })
  undo()
  undo()
  assert.deepEqual(now(), { 批注怎么保存: '批注怎么保存' })
  for (const change of [
    () => editor.commands.setNode('heading', { level: 2 }), () => editor.commands.toggleBulletList(), () => editor.commands.toggleBlockquote(), () => editor.commands.setNode('codeBlock'),
    () => editor.commands.toggleBold(),
  ]) {
    pause()
    select('第二段说批注怎么保存。')
    assert.ok(change())
    assert.deepEqual(now(), { 批注怎么保存: '批注怎么保存' })
    undo()
    assert.deepEqual(now(), { 批注怎么保存: '批注怎么保存' })
  }
  // A line that is broken in two still says the same.
  select('怎')
  editor.commands.setTextSelection(editor.state.selection.from)
  editor.commands.splitBlock()
  assert.deepEqual(now(), { 批注怎么保存: '批注|怎么保存' })
  undo()
  assert.deepEqual(now(), { 批注怎么保存: '批注怎么保存' })
})

test('comments follow what someone else does with their text', () => {
  const start = '# 计划\n\n先跑测试，再更新接口文档，然后发布。\n\n- 桌面端：待定\n- 网页版：待定\n- 命令行：待定\n'
  const { editor, now, theirs, show, undo, select, text } = opened(start, '更新接口文档', '网页版：待定')
  const { from } = placeOf(editor.state.doc, '网页版：待定')
  setComments(editor, [...[...commentsIn(editor.state)].map(({ id }) => ({ id, anchor: anchorOf(editor.state.doc, placeOf(editor.state.doc, id))! })), { id: 'second', anchor: anchorOf(editor.state.doc, { from: from + 4, to: from + 6 })! }])
  assert.deepEqual(now(), { 更新接口文档: '更新接口文档', '网页版：待定': '网页版：待定', second: '待定' })
  const isSecond = (): void => {
    const [, line, second] = commentsIn(editor.state) as (PlacedComment & { from: number; to: number })[]
    assert.deepEqual([second!.from, second!.to], [line!.from + 4, line!.to])
  }
  isSecond()
  theirs('- 桌面端：待定\n', '')
  theirs('- 命令行', '- 新的：待定\n- 命令行')
  isSecond()
  theirs('更新接口文档', '把接口文档更新一下')
  assert.equal(now().更新接口文档, '~把接口文档更新一下')
  theirs('把接口文档更新一下', '更新接口文档')
  assert.equal(now().更新接口文档, '更新接口文档')
  // Gone, while others say the same.
  theirs('- 网页版：待定\n', '')
  assert.deepEqual(now(), { 更新接口文档: '更新接口文档', '网页版：待定': '(lost)', second: '(unsure)' })
  // And back.
  show(start)
  assert.deepEqual(now(), { 更新接口文档: '更新接口文档', '网页版：待定': '网页版：待定', second: '待定' })
  isSecond()
  // The user deletes something, someone else writes elsewhere, and the user takes it back.
  select('接口文档，然')
  editor.commands.deleteSelection()
  assert.equal(now().更新接口文档, '~更新')
  theirs('# 计划', '# 新的计划')
  theirs(/$/, '\n最后一段。\n')
  undo()
  assert.equal(now().更新接口文档, '更新接口文档')
  select('先跑测试，再更新接口文档，然后发布。')
  editor.commands.deleteSelection()
  theirs('# 新的计划', '# 计划')
  assert.equal(now().更新接口文档, '(lost)')
  undo()
  assert.deepEqual(now(), { 更新接口文档: '更新接口文档', '网页版：待定': '网页版：待定', second: '待定' })
  assert.equal(text(), `${start}\n最后一段。\n`)
})

test('comments are neither a change of the document nor a step to undo', () => {
  const { editor, text, updates, all, type, select, undo } = opened(EVERYTHING, '发布计划', '桌面端')
  const [doc, count, depth] = [editor.state.doc, updates(), undoDepth(editor.state)]
  setComments(editor, [])
  setComments(editor, all)
  setActiveComment(editor, '桌面端')
  assert.equal(editor.state.doc, doc)
  assert.deepEqual([updates(), undoDepth(editor.state), text()], [count, depth, EVERYTHING])
  // Nor do they cut what is typed into two steps.
  select('最后')
  type('最')
  setActiveComment(editor, undefined)
  setComments(editor, [])
  type('后')
  assert.equal(undoDepth(editor.state), depth + 1)
  undo()
  assert.equal(text(), EVERYTHING)
})

test('setting the same comments again changes nothing, and new ones leave the others alone', () => {
  const { editor, all, now, select, type } = opened('一二三四五六七八九十。\n', '三四五', '七八')
  const before = commentsIn(editor.state)
  const { state } = editor
  setComments(editor, kept(all))
  setActiveComment(editor, undefined)
  assert.equal(editor.state, state)
  setActiveComment(editor, '七八')
  assert.equal(commentsIn(editor.state), before)
  assert.equal(activeComment(editor.state), '七八')
  // One that has moved on since it was kept stays where it is, also when it is set again with what was right a moment ago.
  select('四')
  type('肆')
  assert.deepEqual(now(), { 三四五: '~三肆五', 七八: '七八' })
  const [renewed] = outdatedComments(editor.state) as [Comment]
  assert.deepEqual([renewed.id, renewed.anchor.exact, renewed.anchor.original], ['三四五', '三肆五', '三四五'])
  type('了')
  setComments(editor, [{ id: 'new', anchor: anchorOf(editor.state.doc, placeOf(editor.state.doc, '十'))! }, kept(renewed), all[1]!])
  assert.deepEqual(now(), { new: '十', 三四五: '~三肆了五', 七八: '七八' })
  setComments(editor, [])
  assert.deepEqual([now(), drawn(editor)], [{}, []])
})

test('what is kept of a comment is renewed when its text or what is around it has changed', () => {
  const { editor, all, now, select, type, undo, theirs, text } = opened('先跑测试，再发布。\n\n后面还有很多很多别的内容，和这一条批注没有什么关系，只是为了够长一点。\n\n末尾。\n', '跑测试')
  assert.deepEqual(outdatedComments(editor.state), [])
  // Far away from it.
  theirs('末尾', '结尾')
  assert.deepEqual(outdatedComments(editor.state), [])
  select('跑')
  type('跑回归')
  const renewed = outdatedComments(editor.state)
  assert.deepEqual(renewed.map(({ anchor }) => [anchor.exact, anchor.original]), [['跑回归测试', '跑测试']])
  setComments(editor, renewed)
  assert.deepEqual([now(), outdatedComments(editor.state)], [{ 跑测试: '~跑回归测试' }, []])
  // What is saved is found again.
  const later = opened(text())
  setComments(later.editor, kept(renewed))
  assert.deepEqual(later.now(), { 跑测试: '~跑回归测试' })
  undo()
  assert.deepEqual(now(), { 跑测试: '跑测试' })
  assert.deepEqual(outdatedComments(editor.state).map(({ anchor }) => [anchor.exact, anchor.original, anchor.prefix]), [['跑测试', undefined, all[0]!.anchor.prefix]])
  // Another place says the same now.
  setComments(editor, outdatedComments(editor.state))
  theirs('结尾', '再跑测试')
  assert.ok(outdatedComments(editor.state)[0]!.anchor.alike !== undefined)
})

test('says which comments are at a position, and draws text that several are on once', () => {
  const { editor, select, type } = opened('一二三四五六七八九十。\n\n第二段。\n', '二三四五六', '四五', '六七', '十。|第二')
  const at = (words: string): string[] => commentsAt(editor.state, placeOf(editor.state.doc, words).from)
  assert.deepEqual([at('一'), at('三'), at('五'), at('七'), at('九'), at('二段')], [[], ['二三四五六'], ['四五', '二三四五六'], ['六七', '二三四五六'], [], ['十。|第二']])
  const all = { 二三: '二三四五六', 四五: '四五 二三四五六', 六: '六七 二三四五六', 七: '六七', '十。|第二': '十。|第二' }
  assert.deepEqual(drawn(editor), Object.entries(all).map(([words, ids]) => [words, { 'data-comments': ids }]))
  setActiveComment(editor, '四五')
  assert.deepEqual(drawn(editor).filter(([, attrs]) => 'data-active' in attrs).map(([words]) => words), ['四五'])
  select('七')
  type('柒七')
  assert.deepEqual(drawn(editor).map(([words, attrs]) => [words, 'data-changed' in attrs]), [['二三', false], ['四五', false], ['六', true], ['柒', true], ['十。|第二', false]])
})

test('comments keep up with a user and others who write at the same time', () => {
  const rounds = Number(process.env.FUZZ_ROUNDS ?? 60)
  const tally = { right: 0, unsure: 0, gone: 0, followed: 0, astray: 0, copies: 0, undone: 0, back: 0, lost: 0 }
  const wrong: string[] = []
  for (let round = 1; round <= rounds; round += 1) {
    const notes = new Notes(randomFrom(round))
    let blocks = notes.note(4 + notes.below(16))
    const { editor, show, text, undo, redo, pause } = opened(markdownOf(blocks))
    const linesOf = (): { text: string; from: number; to: number }[] => {
      const lines: { text: string; from: number; to: number }[] = []
      editor.state.doc.descendants((node, at) => { if (node.isTextblock) lines.push({ text: node.textContent, from: at + 1, to: at + 1 + node.content.size }) })
      return lines
    }
    const list: Comment[] = []
    for (let left = 8; left > 0; left -= 1) {
      const { from, to } = notes.pick(linesOf())
      const start = from + notes.below(to - from)
      const anchor = anchorOf(editor.state.doc, { from: start, to: start + 1 + notes.below(to - start) })
      if (anchor !== undefined) list.push({ id: String(list.length), anchor })
    }
    setComments(editor, list)
    const [start, first] = [kept(commentsIn(editor.state)), editor.state.doc]
    assert.ok(start.every((comment, at) => comment.state === 'found' && bare(said(first, comment.from, comment.to)) === bare(list[at]!.anchor.exact)))
    // The user writes, deletes and takes back.
    for (let left = 1 + notes.below(8); left > 0; left -= 1) {
      const line = notes.pick(linesOf())
      const from = line.from + notes.below(line.to - line.from + 1)
      if (notes.chance(0.5)) pause()
      if (notes.chance(0.2)) undo()
      else if (notes.chance(0.1)) redo()
      else if (notes.chance(0.5)) editor.view.dispatch(editor.state.tr.insertText(notes.pick(['好', 'x', '待定', ' and so on']), from))
      else editor.view.dispatch(editor.state.tr.delete(from, Math.min(editor.state.doc.content.size - 1, from + 1 + notes.below(notes.chance(0.3) ? 60 : 6))))
      for (const comment of commentsIn(editor.state)) if ('from' in comment) assert.ok(comment.from < comment.to && comment.to <= editor.state.doc.content.size)
    }
    while (undo()) tally.undone += 1
    assert.ok(editor.state.doc.eq(first), `round ${round}: ${text()}`)
    for (const [at, comment] of commentsIn(editor.state).entries()) {
      if ('from' in comment) assert.deepEqual(comment, start[at], `round ${round}`)
      else tally.lost += 1
      tally.back += 1
    }
    // Others add, remove, move and reword blocks.
    for (let left = 3; left > 0; left -= 1) {
      const [before, places] = [blocks, commentsIn(editor.state)]
      const linesBefore = linesOf()
      blocks = notes.rewritten(blocks)
      show(markdownOf(blocks))
      const lines = linesOf()
      for (const [at, comment] of commentsIn(editor.state).entries()) {
        const was = places[at]!
        if (!('from' in was)) continue
        const index = linesBefore.findIndex(({ from, to }) => from <= was.from && was.to <= to)
        const line = linesBefore[index]!
        const own = lineNumbers(before)[index]
        // The head of a table comes and goes.
        if (own === undefined) continue
        const now = lineNumbers(blocks).findIndex(other => other?.block === own.block && other.cell === own.cell)
        const isIn = 'from' in comment && now !== -1 && lines[now]!.from <= comment.from && comment.to <= lines[now]!.to
        if (lines[now]?.text !== line.text) {
          // Removed or reworded.
          tally.gone += 1
          if (isIn) tally.followed += 1
          else if (comment.state === 'found') tally.astray += 1
          continue
        }
        const expected = lines[now]!.from + was.from - line.from
        const words = said(editor.state.doc, expected, expected + was.to - was.from)
        const isRepeated = [linesBefore, lines].some(lines => bare(lines.map(({ text }) => text).join('')).split(bare(words)).length > 2)
        const what = `round ${round}, ${comment.id}: ${JSON.stringify(was)} -> ${JSON.stringify(comment)}, at ${expected}\n${markdownOf(before)}\n->\n${markdownOf(blocks)}`
        const place = 'from' in comment ? lineNumbers(blocks)[lines.findIndex(({ from, to }) => from <= comment.from && comment.to <= to)] : undefined
        if (place !== undefined && place.block !== own.block && textsOf(blocks, place.block) === textsOf(blocks, own.block)) tally.copies += 1
        else if ('from' in comment && comment.from !== expected) wrong.push(what)
        else assert.ok('from' in comment || isRepeated && comment.state === 'unsure', what)
        tally['from' in comment ? 'right' : 'unsure'] += 1
      }
    }
    editor.destroy()
  }
  assert.ok(tally.lost * 10_000 <= tally.back, JSON.stringify(tally))
  // When a row makes way for one that says almost the same. None in as many as are tried here.
  assert.ok(wrong.length * 10_000 <= tally.right, wrong.join('\n'))
  // Someone wrote a second block with the very words of another one next to it.
  assert.ok(tally.copies * 1000 <= tally.right, JSON.stringify(tally))
  assert.ok(tally.unsure * 20 <= tally.right, JSON.stringify(tally))
  assert.ok(tally.astray * 20 <= tally.gone, JSON.stringify(tally))
  if (process.env.FUZZ_ROUNDS !== undefined) console.log({ ...tally, wrong: wrong.length })
})

test('the first wording somewhere else is not enough to say it is there', () => {
  const anchor = { exact: '周五之前写完', original: '待定', prefix: '接口的说明要在', suffix: '，由小王负责。', at: 0 }
  assert.deepEqual(findIn(docOf('桌面端的图标：待定。\n\n网页版也一样。\n'), anchor), { state: 'unsure' })
})

test('where a comment is, is kept when nothing else tells it from others', () => {
  const { editor } = opened(`${'- 完成\n'.repeat(700)}`)
  const from = 350 * 6 + 3
  const anchor = kept(anchorOf(editor.state.doc, { from, to: from + 2 })!)
  assert.equal(anchor.alike, 1)
  setComments(editor, [{ id: 'c', anchor }])
  editor.view.dispatch(editor.state.tr.insert(0, editor.schema.nodes.paragraph!.create(null, editor.schema.text('新的一段在最上面。'))))
  const [renewed] = outdatedComments(editor.state)
  const again = opened(new MarkdownDoc('', editor.schema).save(editor.state.doc))
  setComments(again.editor, [renewed ?? { id: 'c', anchor }])
  assert.deepEqual(again.now(), { c: '完成' })
})

test('a comment that is given again with another passage goes there', () => {
  const { editor, now } = opened('一二三四五六七八九十。\n', '三四')
  setComments(editor, [{ id: '三四', anchor: anchorOf(editor.state.doc, placeOf(editor.state.doc, '八九'))! }])
  assert.deepEqual(now(), { 三四: '八九' })
})

test('a place for a comment that has its text changes nothing', () => {
  const { editor, now } = opened('一二三四五六七八九十。\n', '三四')
  placeComments(editor, new Map([['三四', placeOf(editor.state.doc, '八九')]]))
  assert.deepEqual(now(), { 三四: '三四' })
})

test('a task that becomes an item keeps its comment', () => {
  const { editor, now, select } = opened('- [ ] 跑测试\n\n- 完成\n', '跑测试')
  select('测')
  editor.commands.toggleBulletList()
  assert.deepEqual(now(), { 跑测试: '跑测试' })
})

test('the same words typed elsewhere after a deletion are not its text', () => {
  const { editor, now, select } = opened('先更新接口文档。\n\n结尾：\n', '更新接口文档')
  select('更新接口文档')
  editor.commands.deleteSelection()
  editor.commands.setTextSelection(placeOf(editor.state.doc, '：').to)
  editor.view.dispatch(editor.state.tr.insertText('更新接口文档'))
  assert.deepEqual(now(), { 更新接口文档: '(lost)' })
})

test('nor does an undo of something else take a comment to them', () => {
  const { editor, now, select, pause, undo } = opened('先更新接口文档。\n\n结尾：\n', '更新接口文档')
  select('更新接口文档')
  editor.commands.deleteSelection()
  editor.view.dispatch(editor.state.tr.insertText('更新接口文档', placeOf(editor.state.doc, '：').to))
  pause()
  select('结尾')
  editor.commands.deleteSelection()
  undo()
  assert.deepEqual(now(), { 更新接口文档: '(lost)' })
})

test('text that has not changed, while another place looks more like it, is not sure', () => {
  const { editor, now, show } = opened('- 试\n\n## 试\n')
  setComments(editor, [{ id: 'c', anchor: anchorOf(editor.state.doc, { from: 3, to: 4 })! }])
  show('- 试\n## 试\n')
  show('\n## 试\n\n- 试\n')
  assert.deepEqual(now(), { c: '(unsure)' })
})

test('where others moved the text from is not where an undo brings it back', () => {
  const { editor, now, show, undo, pause } = opened('## 跑测试，待定跑\n\n待定更新文档\n', '新')
  pause()
  editor.view.dispatch(editor.state.tr.delete(5, 16))
  show('更新文档跑\n\n## 跑测试，\n')
  assert.deepEqual(now(), { 新: '新' })
  show('更新文档跑 跑\n\n## 跑测试，\n')
  undo()
  editor.view.dispatch(editor.state.tr.insertText('待', 2, 4))
  assert.match(now().新!, /^\(/)
})

test('a comment on words that others have replaced is on what they wrote', () => {
  const { editor, now, theirs } = opened(PLAN, '跑两周，对比', '先切账单任务')
  theirs('两套队列并行跑两周，对比数量。', '两套队列并行跑满一个账期，再核对金额。')
  theirs('先切账单任务，它最容易重放。', '邮件任务最先切，量最小。')
  // All that was written in one go is one piece.
  assert.deepEqual(now(), { '跑两周，对比': '~跑满一个账期，再核对金额', 先切账单任务: '~邮件任务最先切，量最小' })
  // What is kept of it from here on says what it was, too.
  assert.deepEqual(outdatedComments(editor.state).map(({ anchor }) => [anchor.exact, anchor.original]), [['跑满一个账期，再核对金额', '跑两周，对比'], ['邮件任务最先切，量最小', '先切账单任务']])
  theirs('跑满一个账期，再核对金额', '跑两周，对比数量')
  assert.equal(now()['跑两周，对比'], '跑两周，对比')
})

test('a word that is replaced in one place and still said in another is followed where it was', () => {
  const { now, theirs } = opened(PLAN, '两周')
  theirs('两套队列并行跑两周，对比数量。', '两套队列并行跑满一个账期，对比数量。')
  assert.deepEqual(now(), { 两周: '~满一个账期' })
})

test('a comment on a line that others have moved does not go to the line that is there now', () => {
  const { now, show } = opened('- 接口：待定\n- 文档：待定\n\n以后再看。待定\n', '待定')
  show('- 命令行：完成\n- 文档：待定\n\n以后再看。待定\n\n- 接口：待定\n')
  assert.doesNotMatch(now().待定!, /完成/)
})

test('a comment does not go to another kind of block, nor to where nothing is left', () => {
  const { now, theirs } = opened(PLAN, '并行跑两周', '最容易重放')
  theirs('两套队列并行跑两周，对比数量。', '- 先停旧队列\n- 再开新队列')
  theirs('先切账单任务，它最容易重放。看板再留两周。', '')
  assert.deepEqual(now(), { 并行跑两周: '(lost)', 最容易重放: '(lost)' })
})

test('a comment on two words does not go to all of a text that others have written anew', () => {
  const { now, show } = opened('We move the billing jobs first.\n\nThe dashboards stay for two weeks.\n\n- Tell support\n\n## Risks\n\nSome customers may see duplicate mails.\n', 'billing jobs', 'duplicate mails')
  show('先切账单任务，它最容易重放。\n\n看板再保留两周。\n\n- 通知客服\n\n## 风险\n\n部分客户会收到重复的邮件。\n')
  assert.deepEqual(now(), { 'billing jobs': '(lost)', 'duplicate mails': '(lost)' })
  const { now: after, show: write } = opened(PLAN, '并行跑两周')
  write(PLAN.replace('两套队列并行跑两周，对比数量。', 'Run both of them.\n\n- until the month ends\n\nThen compare.'))
  assert.deepEqual(after(), { 并行跑两周: '(lost)' })
})

test('text that others move by way of something else is found where it is in the end', () => {
  const { now, theirs } = opened(PLAN, '账单任务')
  theirs('先切账单任务，它最容易重放。看板再留两周。', '（这一段移到附录。）')
  assert.deepEqual(now(), { 账单任务: '~（这一段移到附录。）' })
  theirs(/$/, '\n## 附录\n\n先切账单任务，它最容易重放。看板再留两周。\n')
  assert.deepEqual(now(), { 账单任务: '账单任务' })

  const { now: swapped, theirs: write } = opened('- Write the tests\n- Publish the package\n- Tell the others\n', 'Write the tests', 'Publish the package')
  write('Write the tests', 'TMP')
  write('Publish the package', 'Write the tests')
  write('TMP', 'Publish the package')
  assert.deepEqual(swapped(), { 'Write the tests': 'Write the tests', 'Publish the package': 'Publish the package' })
})

test('words of a short line are followed also when other lines have them', () => {
  for (const [text, on, from, to, expected] of [
    ['| 谁 | 做什么 |\n| --- | --- |\n| 小王 | 接口 |\n| 小李 | 文档 |\n| 小王 | 测试 |\n', '小王', '小王', 'Anna', '~Anna'],
    ['- 灰度\n- 全量\n\n灰度以后看一天的数据。\n', '灰度', '- 灰度', '- 内部试用', '~内部试用'],
    ['## 风险\n\n最大的风险是丢消息。\n', '风险', '## 风险', '## 要当心的事', '~要当心的事'],
  ] as const) {
    const { now, theirs } = opened(text, on)
    theirs(from, to)
    assert.deepEqual(now(), { [on]: expected })
  }
})

test('two pages with the same text agree on where a comment is', () => {
  const pages = [opened(PLAN, '并行跑两周'), opened(PLAN, '并行跑两周')] as const
  const [mine, other] = pages
  mine.select('两周，对比')
  mine.editor.view.dispatch(mine.editor.state.tr.insertText('一个月。对比'))
  other.show(mine.text())
  let writes = 0
  // Each page writes down where it has the comment, and the other one hears of that.
  for (let turn = 0; turn < 12; turn += 1) {
    const renewed = outdatedComments(pages[turn % 2]!.editor.state)
    if (renewed.length === 0) continue
    writes += 1
    for (const { editor } of pages) setComments(editor, kept(renewed))
  }
  assert.ok(writes <= 2, `${writes} writes`)
  assert.deepEqual(mine.now(), other.now())
})

test('words that were replaced while the document was not open are followed when all around them is the same', () => {
  const { all } = opened(PLAN, '两周')
  for (const [instead, expected] of [['满一个账期', '~满一个账期'], ['', '(unsure)']] as const) {
    const { editor, now } = opened(PLAN.replace('两周', instead))
    setComments(editor, all)
    assert.deepEqual(now(), { 两周: expected })
  }
})

test('of equal lines that were the same as the one removed, none is sure', () => {
  const { editor, now, show } = opened('- 完成\n- 完成\n- 完成\n')
  setComments(editor, [{ id: 'c', anchor: anchorOf(editor.state.doc, { from: 9, to: 11 })! }])
  assert.equal(commentsIn(editor.state)[0]!.state, 'found')
  show('- 完成\n- 完成\n')
  assert.deepEqual(now(), { c: '(unsure)' })
})

test('an undo of a wider deletion brings back the comment too', () => {
  const { editor, now, undo, pause } = opened('待定，待定，待定\n')
  setComments(editor, [{ id: 'c', anchor: anchorOf(editor.state.doc, { from: 4, to: 6 })! }])
  const start = commentsIn(editor.state)
  for (const [from, to] of [[4, 6], [1, 5]] as const) { pause(); editor.view.dispatch(editor.state.tr.delete(from, to)) }
  undo()
  assert.deepEqual(now(), { c: '(lost)' })
  undo()
  assert.deepEqual(commentsIn(editor.state), start)
})

test('all of a long text that was deleted letter by letter comes back in one undo', () => {
  const long = Array.from({ length: 160 }, (_, at) => String.fromCharCode(0x4e00 + at)).join('')
  const { editor, now, undo } = opened(`前。${long}。后\n`, long)
  const { to, from } = placeOf(editor.state.doc, long)
  for (let at = to; at > from; at -= 1) editor.view.dispatch(editor.state.tr.delete(at - 1, at))
  assert.deepEqual(now(), { [long]: '(lost)' })
  undo()
  assert.deepEqual(now(), { [long]: long })
})

test('what is kept of a comment does not take it to a line that came later', () => {
  const { editor, now, show } = opened('甲组的结论是下周再讨论一次，由小王记录下来。\n', '下周再讨论一次')
  show('甲组的结论是下周再讨论一次，由小王记录下来。\n\n甲组的结论是下周再讨论一次，由小王记录下来的。\n')
  assert.deepEqual(now(), { 下周再讨论一次: '下周再讨论一次' })
  editor.view.dispatch(editor.state.tr.insertText('。', 1))
  show('甲组的结论是下周二再讨论一次，由小王记录下来的。\n')
  assert.equal(now().下周再讨论一次, '(lost)')
})

test('of the wordings a comment had, an undo brings back the longest', () => {
  const { editor, now, undo, redo, pause } = opened('跑测试\n', '测试')
  editor.view.dispatch(editor.state.tr.insertText('测', 3))
  const typed = now()
  undo(); redo(); pause()
  assert.deepEqual(now(), typed)
  editor.view.dispatch(editor.state.tr.insertText('试', 1, 4))
  undo()
  assert.deepEqual(now(), typed)
})

test('an undo beside a deletion does not say where the text was', () => {
  const { editor, now, undo, pause } = opened('待定待定待定\n')
  setComments(editor, [{ id: 'c', anchor: anchorOf(editor.state.doc, { from: 3, to: 4 })! }])
  editor.view.dispatch(editor.state.tr.delete(2, 7)); pause()
  assert.deepEqual([now(), editor.state.doc.textContent], [{ c: '(lost)' }, '待'])
  editor.view.dispatch(editor.state.tr.delete(1, 2))
  undo()
  assert.equal(editor.state.doc.textContent, '待')
  assert.deepEqual(now(), { c: '(lost)' })
  undo()
  assert.deepEqual(commentsIn(editor.state)[0], { id: 'c', state: 'found', from: 3, to: 4 })
})

test('both ends typed again belong to it, with something new beside them', () => {
  const { editor, now } = opened('甲跑测试乙\n', '跑测试')
  editor.view.dispatch(editor.state.tr.delete(2, 3))
  editor.view.dispatch(editor.state.tr.delete(3, 4))
  assert.deepEqual(now(), { 跑测试: '~测' })
  for (const [at, letter] of [[2, '再'], [3, '跑'], [5, '，'], [5, '试']] as const) editor.view.dispatch(editor.state.tr.insertText(letter, at))
  assert.equal(editor.state.doc.textContent, '甲再跑测试，乙')
  assert.deepEqual(now(), { 跑测试: '跑测试' })
})

test('two places as far from one end are not sure', () => {
  const { editor, now, undo, theirs } = opened('更新文档跑\n\n跑\n')
  setComments(editor, [{ id: 'c', anchor: anchorOf(editor.state.doc, { from: 8, to: 9 })! }])
  theirs(/跑\n$/, '跑\nx 跑')
  editor.view.dispatch(editor.state.tr.delete(8, 13))
  undo()
  assert.match(now().c!, /^\(/)
})

test('a space that is left at the end is not marked', () => {
  const { editor, now } = opened('先跑测试 明天，再发布。\n', '跑测试 明天')
  const { from, to } = placeOf(editor.state.doc, '明天')
  editor.view.dispatch(editor.state.tr.delete(from, to))
  assert.equal(now()['跑测试 明天'], '~跑测试')
})

test('text that an open comment is on too does not look done', () => {
  const { editor, all } = opened('一二三四五六七八九十。\n', '二三四五', '四五六七')
  setComments(editor, all.map(comment => ({ ...comment, isDone: comment.id === '二三四五' })))
  assert.deepEqual(drawn(editor).map(([words, attrs]) => [words, 'data-done' in attrs]), [['二三', true], ['四五', false], ['六七', false]])
})

test('text that is back as it was at first is found', () => {
  const anchor = { exact: 'Ship it to ten percent', original: '先在桌面端用一周', prefix: '计划：', suffix: '，再放给所有人。', at: 0.2 }
  assert.deepEqual(findIn(docOf('计划：先在桌面端用一周，再放给所有人。\n'), anchor), { state: 'found', from: 4, to: 12 })
})

test('a comment that was back on all of its text still knows what it said before', () => {
  const { editor, now, undo, pause } = opened('- [ ] 进行中\n\n待定。\n', '定。')
  editor.view.dispatch(editor.state.tr.insertText('待定', 12)); pause()
  editor.view.dispatch(editor.state.tr.delete(11, 13)); pause()
  editor.view.dispatch(editor.state.tr.delete(12, 13))
  undo()
  undo()
  assert.equal(editor.state.doc.lastChild!.textContent, '待定待定。')
  assert.deepEqual(now(), { '定。': '~定待定。' })
})

test('the same letter as far from an end is not what an undo brings back', () => {
  const { editor, now, undo, pause } = opened('一二待三四五六待七八\n')
  setComments(editor, [{ id: 'c', anchor: anchorOf(editor.state.doc, { from: 8, to: 9 })! }])
  editor.view.dispatch(editor.state.tr.delete(5, 10)); pause()
  editor.view.dispatch(editor.state.tr.delete(2, 5))
  undo()
  assert.equal(editor.state.doc.textContent, '一二待三八')
  assert.deepEqual(now(), { c: '(lost)' })
  undo()
  assert.deepEqual(commentsIn(editor.state)[0], { id: 'c', state: 'found', from: 8, to: 9 })
})

test('of several cells of a table, all are what is selected', () => {
  const { editor } = opened('| a | b |\n| --- | --- |\n| one | two |\n| three | four |\n')
  const cell = (text: string): number => editor.state.doc.resolve(find(editor.state.doc, text)).before(-1)
  const said = (from: string, to: string): string | undefined => {
    const selection = CellSelection.create(editor.state.doc, cell(from), cell(to))
    return anchorOf(editor.state.doc, selectedIn(selection as never))?.exact
  }
  assert.equal(said('one', 'four'), 'one\ntwo\nthree\nfour')
  assert.equal(said('four', 'one'), 'one\ntwo\nthree\nfour')
  assert.equal(said('two', 'two'), 'two')
})

test('text to say something about is more than spaces', () => {
  const { editor: { state: { doc } } } = opened('a b\n\n---\n\nc')
  const at = find(doc, 'a b')
  assert.deepEqual([hasText(doc, { from: at, to: at + 1 }), hasText(doc, { from: at + 1, to: at + 2 }), hasText(doc, { from: at + 3, to: at + 5 }), hasText(doc, { from: at + 3, to: doc.content.size })], [true, false, false, true])
})
