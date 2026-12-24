/** Comments and the changes of others in one document: where a comment is when others have taken its text away. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import type { DecorationSet } from '@tiptap/pm/view'
import { withoutChanges } from '../src/client/editor/changes.ts'
import { anchorOf, hasText, selectedIn, type Comment } from '../src/client/editor/comments.ts'
import { MarkdownDoc } from '../src/client/editor/markdown.ts'
import type { Anchor } from '../src/client/editor/passages.ts'
import { Remarks, remarksIn } from '../src/client/editor/remarks.ts'
import { editorExtensions } from '../src/client/editor/schema.ts'
import { showBlocks } from '../src/client/editor/show.ts'
import { dispatchTheirs } from '../src/client/editor/undo.ts'
import { find, withPlugins } from './editor.ts'

const NOTE = `# 发布计划

先在桌面端用一周，再放给所有人。

这一段后来不要了，因为别处已经写过。

## 步骤

1. 备份
2. 灰度 10%，观察 30 分钟
3. 全量发布
`

const passage = (exact: string, more: Partial<Anchor> = {}): Anchor => ({ exact, prefix: '', suffix: '', at: 0, ...more })

/** A document that is open, with what there is to say about it. */
function opened(text: string, comments: readonly Comment[] = []) {
  const remarks = new Remarks()
  const editor = new Editor({ element: null, extensions: [...editorExtensions, ...remarksIn(remarks)], content: new MarkdownDoc(text).doc.toJSON() })
  withPlugins(editor)
  const said = (from: number, to: number): string => editor.state.doc.textBetween(from, to, '|')
  remarks.attach(editor)
  remarks.comment(comments)
  return {
    remarks, editor,
    /** An agent writes the file anew, and the page is told what it said before. */
    theirs: (now: string, before = text) => {
      const { tr } = editor.state
      showBlocks(tr, new MarkdownDoc(now, editor.schema).doc.children)
      dispatchTheirs(editor, tr)
      remarks.compare(before)
    },
    now: () => Object.fromEntries(remarks.getSnapshot().placed.map(comment => [comment.id, 'from' in comment ? `${comment.state} ${said(comment.from, comment.to)}` : comment.state])),
    changes: () => remarks.getSnapshot().changes.map(({ removed, added }) => `${removed}→${added}`),
    /** Which elements the text has, by a part of their class or another attribute. */
    drawn: (what: string) => editor.state.plugins.flatMap(plugin => (plugin.props.decorations?.call(plugin, editor.state) as DecorationSet | undefined)?.find() ?? [])
      .filter(piece => JSON.stringify((piece as unknown as { type: { attrs?: object } }).type.attrs ?? {}).includes(what)).map(({ from, to }) => said(from, to)),
  }
}

/** With what is kept of comments on parts of a text, as the page makes them. */
function commented(text: string, ...on: string[]) {
  const { editor } = opened(text)
  const all = on.map((id): Comment => {
    let anchor: Anchor | undefined
    const { doc } = editor.state
    const probe = new Remarks([{ id: 'x', label: () => '', icon: null, shortcut: 'x', run: (passage) => { anchor = passage } }])
    const shortcuts = remarksIn(probe).at(-1)!.config.addKeyboardShortcuts as unknown as (this: { editor: object }) => { x: () => boolean }
    doc.descendants((node, at) => {
      const start = node.isTextblock ? node.textContent.indexOf(id) : -1
      if (start !== -1 && anchor === undefined) shortcuts.call({ editor: { state: { doc, selection: TextSelection.create(doc, at + 1 + start, at + 1 + start + id.length) } } }).x()
    })
    assert.ok(anchor !== undefined, id)
    return { id, anchor }
  })
  return opened(text, all)
}

const less = NOTE.replace('这一段后来不要了，因为别处已经写过。\n\n', '')
const own: Comment = { id: 'c', anchor: passage('后来不要了', { prefix: '这一段', suffix: '，因为别处已经写过。', heading: '发布计划', at: 0.3 }) }

test('without what others changed, the document is what it was, and each part of that has a place in what it is now', () => {
  const { editor, theirs } = opened(NOTE)
  assert.equal(withoutChanges(editor.state), undefined)
  theirs(NOTE.replace('用一周', '用三天').replace('这一段后来不要了，因为别处已经写过。\n\n', '').replace('3. 全量发布', '3. 全量发布\n4. 写总结'))
  const { doc, placeOf } = withoutChanges(editor.state)!
  assert.ok(new MarkdownDoc(NOTE, editor.schema).isIn(doc))
  const at = (words: string): { from: number; to: number } => {
    let from = -1
    doc.descendants((node, position) => { if (node.isText && node.text!.includes(words)) from = position + node.text!.indexOf(words) })
    return { from, to: from + words.length }
  }
  const now = (words: string): string => { const { from, to } = placeOf(at(words)); return editor.state.doc.textBetween(from, to, '|') }
  assert.equal(now('再放给所有人'), '再放给所有人')
  assert.equal(now('在桌面端用一周'), '在桌面端用三天')
  assert.equal(now('一周'), '三天')
  assert.equal(now('这一段后来不要了'), '')
  assert.equal(now('全量发布'), '全量发布')
})

test('a comment on text that others have removed is at that change, until the user has seen it', () => {
  const { remarks, theirs, now, changes } = commented(NOTE, '后来不要了', '一周')
  const less = NOTE.replace('这一段后来不要了，因为别处已经写过。\n\n', '')
  theirs(less)
  assert.deepEqual(now(), { 后来不要了: 'changed ', 一周: 'found 一周' })
  assert.deepEqual(changes(), ['这一段后来不要了，因为别处已经写过。→'])
  const [comment] = remarks.getSnapshot().placed
  const [change] = remarks.getSnapshot().changes
  assert.ok(comment !== undefined && 'from' in comment)
  assert.deepEqual([comment.from, comment.to], [change!.from, change!.to])
  remarks.compare(undefined)
  assert.deepEqual(now(), { 后来不要了: 'lost', 一周: 'found 一周' })
})

test('a comment does not go to another kind of block that has come in the place of its text', () => {
  const { remarks, theirs, now, drawn } = commented(NOTE, '后来不要了')
  theirs(NOTE.replace('这一段后来不要了，因为别处已经写过。', '- 换成了\n- 一个列表'))
  assert.deepEqual(now(), { 后来不要了: 'changed 换成了|一个列表' })
  assert.deepEqual(drawn('md-editor-comment'), [])
  assert.deepEqual(remarks.outdated(), [])
  remarks.compare(undefined)
  assert.deepEqual(now(), { 后来不要了: 'lost' })
})

test('the place goes along when the user types above it, and stays the same object when nothing moves', () => {
  const { remarks, editor, theirs, now } = commented(NOTE, '后来不要了')
  theirs(NOTE.replace('这一段后来不要了，因为别处已经写过。\n\n', ''))
  const { placed } = remarks.getSnapshot()
  editor.view.dispatch(editor.state.tr.insertText('。', editor.state.doc.content.size - 2))
  assert.equal(remarks.getSnapshot().placed, placed)
  editor.view.dispatch(editor.state.tr.insertText('新', 1))
  const [[was], [is]] = [placed, remarks.getSnapshot().placed]
  assert.ok(was !== undefined && 'from' in was && is !== undefined && 'from' in is)
  assert.equal(is.from, was.from + 1)
  assert.deepEqual(now(), { 后来不要了: 'changed ' })
})

test('a comment on text that others have written anew is on what they wrote, and stays there once the user has seen it', () => {
  const { remarks, theirs, now, drawn } = commented(NOTE, '先在桌面端用一周，再放给所有人。')
  theirs(NOTE.replace('先在桌面端用一周，再放给所有人。', 'Ship it to ten percent of all users.'))
  assert.deepEqual(now(), { '先在桌面端用一周，再放给所有人。': 'changed Ship it to ten percent of all users.' })
  assert.deepEqual(drawn('md-editor-comment'), ['Ship it to ten percent of all users.'])
  const renewed = remarks.outdated()
  assert.deepEqual(renewed.map(({ anchor }) => [anchor.exact, anchor.original]), [['Ship it to ten percent of all users.', '先在桌面端用一周，再放给所有人。']])
  remarks.comment(renewed)
  remarks.compare(undefined)
  assert.deepEqual(now(), { '先在桌面端用一周，再放给所有人。': 'changed Ship it to ten percent of all users.' })
})

for (const [what, change] of [
  ['removed', (text: string) => text.replace('这一段后来不要了，因为别处已经写过。\n\n', '')],
  ['written anew', (text: string) => text.replace('这一段后来不要了，因为别处已经写过。', 'Ship it to ten percent of all users.')],
] as const) {
  test(`text that others have ${what} has its comment again when the user puts it back, and loses it with an undo of that`, () => {
    const { remarks, editor, theirs, now } = commented(NOTE, '后来不要了')
    theirs(change(NOTE))
    const [shown] = Object.values(now())
    remarks.comment(remarks.outdated().length > 0 ? remarks.outdated() : [{ id: '后来不要了', anchor: passage('后来不要了') }])
    remarks.revert()
    assert.deepEqual(now(), { 后来不要了: 'found 后来不要了' })
    editor.commands.undo()
    assert.equal(now().后来不要了, what === 'removed' ? 'lost' : shown)
  })

  test(`a comment on text that was ${what} before the page was opened is where that was, too`, () => {
    const comment: Comment = { id: 'c', anchor: passage('后来不要了', { prefix: '这一段', suffix: '，因为别处已经写过。', heading: '发布计划', at: 0.3 }) }
    const { remarks, now } = opened(change(NOTE), [comment])
    assert.deepEqual(now(), { c: 'lost' })
    remarks.compare(NOTE)
    assert.match(now().c!, /^changed /)
    remarks.revert()
    assert.deepEqual(now(), { c: 'found 后来不要了' })
  })
}

test('text that the user has deleted is not where others changed something', () => {
  const { remarks, editor, theirs, now } = commented(NOTE, '观察 30 分钟')
  theirs(NOTE.replace('用一周', '用三天'))
  let from = -1
  editor.state.doc.descendants((node, at) => { if (node.isText && node.text!.includes('，观察')) from = at + node.text!.indexOf('，观察') })
  editor.view.dispatch(editor.state.tr.delete(from, from + '，观察 30 分钟'.length))
  // The Host tells what it would say without the agent, with what the user has done since.
  remarks.compare(NOTE.replace('，观察 30 分钟', ''))
  assert.deepEqual(now(), { '观察 30 分钟': 'lost' })
})

test('a comment nobody waits for looks different, and stays where it is', () => {
  const { remarks, drawn, now } = commented(NOTE, '一周', '备份')
  const comments = remarks.getSnapshot().placed.map(({ id }) => ({ id, anchor: passage(id) }))
  remarks.comment(comments)
  const { placed } = remarks.getSnapshot()
  assert.deepEqual(drawn('data-done'), [])
  remarks.comment(comments.map(comment => ({ ...comment, isDone: comment.id === '备份' })))
  assert.deepEqual(drawn('data-done'), ['备份'])
  assert.equal(remarks.getSnapshot().placed, placed)
  remarks.comment(comments)
  assert.deepEqual([drawn('data-done'), now()], [[], { 一周: 'found 一周', 备份: 'found 备份' }])
})

test('the original is what was read, for as long as there is something to compare with', () => {
  const loose = '标题\n===\n\n* a\n* b\n'
  const { remarks, editor, theirs } = opened(loose)
  assert.equal(remarks.original, undefined)
  theirs('# 标题\n\n- a\n- c\n', loose)
  assert.equal(remarks.original!.isIn(editor.state.doc), false)
  remarks.revert()
  assert.ok(remarks.original!.isIn(editor.state.doc))
  assert.equal(remarks.original!.save(editor.state.doc), loose)
  remarks.compare(undefined)
  assert.equal(remarks.original, undefined)
})

test('an undo of a revert is compared again, as the text was the same before', () => {
  const { remarks, editor, theirs, changes } = opened(NOTE)
  const now = NOTE.replace('用一周', '用三天').replace('3. 全量发布', '3. 全量发布\n4. 写总结')
  theirs(now)
  const all = changes()
  assert.equal(all.length, 2)
  for (const left of [0, 1]) {
    remarks.revert(left === 0 ? undefined : remarks.getSnapshot().changes[0]!.id)
    assert.equal(changes().length, left)
    editor.commands.undo()
    // Nothing was saved in between, so the page is told the same.
    remarks.compare(NOTE)
    assert.deepEqual(changes(), all)
  }
  const { changes: shown } = remarks.getSnapshot()
  remarks.compare(NOTE)
  assert.equal(remarks.getSnapshot().changes, shown)
})

test('a block of others that the user has made a list of is taken back with its bullet', () => {
  const { remarks, editor, theirs } = opened('# t\n\na\n')
  theirs('# t\n\na\n\nnew one\n')
  editor.commands.setTextSelection(find(editor.state.doc, 'new one'))
  editor.commands.toggleBulletList()
  remarks.compare('# t\n\na\n')
  remarks.revert()
  assert.ok(new MarkdownDoc('# t\n\na\n', editor.schema).isIn(editor.state.doc))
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

test('each click on something in the text counts, also on what is active already', () => {
  const { remarks, editor } = commented(NOTE, '一周')
  const at = find(editor.state.doc, '一周')
  const clicks = (position: number): [string | undefined, number] => {
    remarks.point(position)
    const { active, pointed } = remarks.getSnapshot()
    return [active, pointed]
  }
  assert.deepEqual([clicks(at), clicks(at + 1), clicks(at - 3), clicks(at)], [['一周', 1], ['一周', 2], [undefined, 2], ['一周', 3]])
})

test('a comment that others have moved twice is back on its text when that is', () => {
  const table = (a: string, b: string): string => `| 事项 | 谁 |\n| --- | --- |\n| ${a} | ${b} |\n`
  const was = `- [ ] 待定\n\n${table('检查日志', 'Tom')}`
  const { remarks, theirs, now } = commented(was, '检查日志')
  theirs('- [ ] 待定\n', was)
  theirs(table('clean up', 'Anna'), was)
  remarks.revert()
  assert.deepEqual(now(), { 检查日志: 'found 检查日志' })
})

test('comments that come after the changes are where their text was', () => {
  const { remarks, now } = opened(less)
  remarks.compare(NOTE)
  remarks.comment([own])
  assert.deepEqual(now(), { c: 'changed ' })
})

test('a comment that has its text is not looked for', () => {
  const { theirs, now } = commented(NOTE, '再放给所有人')
  theirs(NOTE.replace('用一周', '用三天'))
  assert.deepEqual(now(), { 再放给所有人: 'found 再放给所有人' })
})

test('choosing a comment that has its text does not set off a change', () => {
  const { remarks, theirs, drawn } = commented(NOTE, '先在桌面端用一周，再放给所有人。')
  theirs(NOTE.replace('先在桌面端用一周，再放给所有人。', 'Ship it to ten percent of all users.'))
  remarks.activate('先在桌面端用一周，再放给所有人。')
  assert.deepEqual([drawn('data-active'), drawn('is-active')], [['Ship it to ten percent of all users.'], []])
})

test('typing that moves nothing tells nobody', () => {
  const { remarks, editor } = commented(NOTE, '一周')
  let count = 0
  remarks.subscribe(() => { count += 1 })
  editor.view.dispatch(editor.state.tr.insertText('。', editor.state.doc.content.size - 2))
  assert.equal(count, 0)
})

test('the text of the comment the user looks at is set off', () => {
  const { remarks, drawn } = commented(NOTE, '一周', '备份')
  remarks.activate('一周')
  assert.deepEqual(drawn('data-active'), ['一周'])
  remarks.activate(undefined)
  assert.deepEqual(drawn('data-active'), [])
})

test('of a comment on text that is gone the change is set off', () => {
  const { remarks, theirs, drawn } = commented(NOTE, '后来不要了')
  theirs(NOTE.replace('这一段后来不要了，因为别处已经写过。', '- 换成了\n- 一个列表'))
  remarks.activate('后来不要了')
  assert.deepEqual(drawn('is-active'), ['换成了|一个列表'])
})

test('a click on text with a comment and a change is for the comment', () => {
  const { remarks, theirs } = commented(NOTE, '先在桌面端用一周，再放给所有人。')
  theirs(NOTE.replace('先在桌面端用一周，再放给所有人。', 'Ship it to ten percent of all users.'))
  const [comment] = remarks.getSnapshot().placed as unknown as [{ id: string; from: number }]
  remarks.point(comment.from + 3)
  assert.equal(remarks.getSnapshot().active, comment.id)
})

test('another editor shows the same changes', () => {
  const { remarks, theirs, changes } = commented(NOTE, '一周')
  const now = NOTE.replace('用一周', '用三天')
  theirs(now)
  const next = new Editor({ element: null, extensions: [...editorExtensions, ...remarksIn(remarks)], content: new MarkdownDoc(now).doc.toJSON() })
  withPlugins(next)
  remarks.attach(next)
  assert.deepEqual(changes(), ['一周→三天'])
})

const twoEditors = () => {
  const remarks = new Remarks()
  const [first, second] = [0, 1].map(() => { const editor = new Editor({ element: null, extensions: [...editorExtensions, ...remarksIn(remarks)], content: new MarkdownDoc(NOTE).doc.toJSON() }); withPlugins(editor); return editor }) as [Editor, Editor]
  return { remarks, first, second }
}

test('an editor that goes late does not take the next one with it', () => {
  const { remarks, first, second } = twoEditors()
  const detach = remarks.attach(first)
  remarks.attach(second)
  detach()
  remarks.comment([{ id: 'c', anchor: passage('备份') }])
  assert.equal(remarks.getSnapshot().placed.length, 1)
})

test('an editor that is gone says nothing more', () => {
  const { remarks, first } = twoEditors()
  const detach = remarks.attach(first)
  remarks.comment([{ id: 'c', anchor: passage('备份') }])
  detach()
  const state = remarks.getSnapshot()
  first.view.dispatch(first.state.tr.insertText('新', 1))
  assert.equal(remarks.getSnapshot(), state)
})

test('comments given before there is an editor are shown in it', () => {
  const { remarks, first } = twoEditors()
  remarks.comment([{ id: 'c', anchor: passage('备份') }])
  remarks.attach(first)
  assert.equal(remarks.getSnapshot().placed.length, 1)
})

test('a second click at the same place is told once', () => {
  const { remarks } = commented(NOTE, '一周')
  const [comment] = remarks.getSnapshot().placed as unknown as [{ from: number }]
  remarks.point(comment.from + 1)
  let count = 0
  remarks.subscribe(() => { count += 1 })
  remarks.point(comment.from + 1)
  assert.equal(count, 1)
})

test('with nothing selected the key is left to others', () => {
  const { editor } = opened(NOTE)
  const extension = remarksIn(new Remarks([{ id: 'x', label: () => '', icon: null, shortcut: 'x', run: () => {} }])).at(-1)!
  const shortcuts = extension.config.addKeyboardShortcuts as unknown as (this: { editor: object }) => { x: () => boolean }
  assert.equal(shortcuts.call({ editor: { state: { doc: editor.state.doc, selection: TextSelection.create(editor.state.doc, 1) } } }).x(), false)
})

test('who has stopped listening hears nothing', () => {
  const { remarks } = commented(NOTE, '一周')
  let count = 0
  remarks.subscribe(() => { count += 1 })()
  remarks.activate('一周')
  assert.equal(count, 0)
})
