/** Comments and the changes of others in one document: where a comment is when others have taken its text away. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import type { DecorationSet } from '@tiptap/pm/view'
import { find, withPlugins } from '../../../test-setup/editor.ts'
import { openWith } from '../../../test-setup/remarks.ts'
import type { Anchor } from '../../shared-with-plugins/both/passages.ts'
import { dispatchTheirs } from '../editor/undo.ts'
import { MarkdownDoc } from '../markdown/markdown.ts'
import { editorExtensions } from '../markdown/schema.ts'
import { withoutChanges } from './changes.ts'
import type { Comment } from './comments.ts'
import { Remarks, remarksIn, shortcutsOf } from './remarks.ts'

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
  const { editor, theirs, type } = openWith(remarks, text)
  const said = (from: number, to: number): string => editor.state.doc.textBetween(from, to, '|')
  remarks.comment(comments)
  return {
    remarks, editor, theirs, type,
    /** The user types right behind some words. */
    typeBehind: (words: string, text: string): void => { editor.view.dispatch(editor.state.tr.insertText(text, find(editor.state.doc, words) + words.length)) },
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
    doc.descendants((node, at) => {
      const start = node.isTextblock ? node.textContent.indexOf(id) : -1
      if (start !== -1 && anchor === undefined) shortcutsOf(probe).x!({ doc, selection: TextSelection.create(doc, at + 1 + start, at + 1 + start + id.length) })
    })
    assert.ok(anchor !== undefined, id)
    return { id, anchor }
  })
  return opened(text, all)
}

const less = NOTE.replace('这一段后来不要了，因为别处已经写过。\n\n', '')
const own: Comment = { id: 'c', anchor: passage('后来不要了', { prefix: '这一段', suffix: '，因为别处已经写过。', heading: '发布计划', at: 0.3 }) }

const twoEditors = () => {
  const remarks = new Remarks()
  const [first, second] = [0, 1].map(() => { const editor = new Editor({ element: null, extensions: [...editorExtensions, ...remarksIn(remarks)], content: new MarkdownDoc(NOTE).doc.toJSON() }); withPlugins(editor); return editor }) as [Editor, Editor]
  return { remarks, first, second }
}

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

test('what the text would be without some of the changes can be told, and nothing happens to it', () => {
  const { remarks, editor, theirs, changes } = opened(NOTE)
  const now = NOTE.replace('一周', '三天').replace('3. 全量发布', '3. 分批发布').replace('## 步骤', '## 怎么做')
  theirs(now)
  const all = remarks.getSnapshot().changes
  const { doc } = editor.state
  const idOf = (added: string): string => all.find(change => change.added.includes(added))!.id
  assert.equal(remarks.textWithout([idOf('三天')], now), now.replace('三天', '一周'))
  assert.equal(remarks.textWithout([idOf('分批'), idOf('怎么做')], now), NOTE.replace('一周', '三天'))
  assert.equal(remarks.textWithout(all.map(({ id }) => id), now), NOTE)
  assert.equal(remarks.textWithout([], now), now)
  assert.equal(editor.state.doc, doc)
  assert.equal(changes().length, all.length)
})

/** What the text would be without the changes, once the user has done something to `now`. */
const known = ({ editor, remarks }: Pick<ReturnType<typeof opened>, 'editor' | 'remarks'>, now: string): string | undefined =>
  remarks.beforeNow(new MarkdownDoc(now, editor.schema).save(editor.state.doc))

test('what the text would be without the changes is known while the user takes some back and writes beside the others', () => {
  const note = opened(NOTE)
  const { editor, remarks, theirs, type, typeBehind } = note
  // Nobody has said yet whether others have changed it.
  assert.equal(known(note, NOTE), undefined)
  const now = NOTE.replace('用一周', '用三天').replace('3. 全量发布', '3. 分批发布')
  theirs(now)
  assert.equal(known(note, now), NOTE)
  remarks.revert([remarks.getSnapshot().changes[0]!.id])
  assert.equal(known(note, now), NOTE)
  typeBehind('分批发布', '，慢慢来')
  const slower = NOTE.replace('全量发布', '全量发布，慢慢来')
  assert.equal(known(note, now), slower)
  type('新的')
  assert.equal(known(note, now), slower.replace('# 发布', '# 新的发布'))
  // That is not what the text says.
  assert.equal(remarks.beforeNow(now), undefined)

  // An undo can bring back what others wrote, so somebody else has to say what it was.
  editor.commands.undo()
  assert.equal(known(note, now), undefined)
  remarks.compare(slower)
  assert.equal(known(note, now), slower)
})

test('what the text would be without the changes is known also when what was at the end is put back, and gets an empty line below', () => {
  for (const last of ['- 通知客服\n- 准备好开关', '```\nnpm publish\n```', '| 步骤 | 负责人 |\n| --- | --- |\n| 构建 | 小王 |', '> 出错就回滚。']) {
    const was = `# 发布计划\n\n先用一周，再放给所有人。\n\n${last}\n`
    const now = '# 发布计划\n\n先用三天，再放给所有人。\n'
    const note = opened(now)
    const { editor, remarks, typeBehind } = note
    remarks.compare(was)
    const { childCount } = editor.state.doc
    remarks.revert([remarks.getSnapshot().changes.at(-1)!.id])
    // Tiptap has put the line there.
    assert.equal(editor.state.doc.childCount, childCount + 2)
    assert.equal(known(note, now), was, last)
    typeBehind('所有人', '，慢慢来')
    assert.equal(known(note, now), was.replace('所有人', '所有人，慢慢来'), last)
  }
})

test('without any changes the text is what it would be, until an undo may have brought some back', () => {
  const note = opened(NOTE)
  const { editor, remarks, theirs, typeBehind } = note
  const now = NOTE.replace('用一周', '用三天')
  theirs(now)
  remarks.revert()
  remarks.compare(undefined)
  typeBehind('全量发布', '，慢慢来')
  assert.equal(known(note, NOTE), NOTE.replace('全量发布', '全量发布，慢慢来'))
  editor.commands.undo()
  editor.commands.undo()
  assert.equal(new MarkdownDoc(NOTE, editor.schema).save(editor.state.doc), now)
  assert.equal(known(note, NOTE), undefined)
})

test('what the text would be without a change that somebody has written into is not known', () => {
  const now = NOTE.replace('用一周', '用三天').replace('3. 全量发布', '3. 全量发布\n4. 写总结')
  const done: Record<string, (note: ReturnType<typeof opened>) => unknown> = {
    'into it': ({ typeBehind }) => { typeBehind('写总', '短') },
    'over its edge': ({ editor }) => { const at = find(editor.state.doc, '用三天'); editor.view.dispatch(editor.state.tr.delete(at, at + 2)) },
    'all of it bold': ({ editor }) => editor.chain().selectAll().setBold().run(),
    'all of it quoted': ({ editor }) => editor.chain().selectAll().setBlockquote().run(),
    'by others': ({ editor, remarks }) => {
      dispatchTheirs(editor, editor.state.tr.insertText('新的', 1))
      remarks.recompare()
    },
  }
  for (const [name, run] of Object.entries(done)) {
    const note = opened(NOTE)
    note.theirs(now)
    run(note)
    assert.equal(known(note, now), undefined, name)
  }
})

test('an undo of a revert is compared again, as the text was the same before', () => {
  const { remarks, editor, theirs, changes } = opened(NOTE)
  const now = NOTE.replace('用一周', '用三天').replace('3. 全量发布', '3. 全量发布\n4. 写总结')
  theirs(now)
  const all = changes()
  assert.equal(all.length, 2)
  for (const left of [0, 1]) {
    remarks.revert(left === 0 ? undefined : [remarks.getSnapshot().changes[0]!.id])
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

test('what the user has put back is known for as long as it stands', () => {
  const { remarks, editor, theirs, changes } = opened(NOTE)
  const now = NOTE.replace('用一周', '用三天').replace('3. 全量发布', '3. 全量发布\n4. 写总结')
  theirs(now)
  const standing = (): number => remarks.getSnapshot().reverts.length
  remarks.revert(['no such change'])
  assert.equal(standing(), 0)
  remarks.revert([remarks.getSnapshot().changes[0]!.id])
  const [first] = remarks.getSnapshot().reverts
  editor.view.dispatch(editor.state.tr.insertText('新的', 1))
  theirs(NOTE.replace('用一周', '用一周多').replace('3. 全量发布', '3. 全量发布\n4. 写总结'))
  assert.deepEqual(remarks.getSnapshot().reverts, [first], 'typing, and what others write, leave it')
  remarks.revert()
  assert.deepEqual([standing(), changes()], [2, []])
  editor.commands.undo()
  assert.deepEqual(remarks.getSnapshot().reverts, [first])
  editor.commands.redo()
  assert.equal(standing(), 2)
  while (editor.can().undo()) editor.commands.undo()
  assert.equal(standing(), 0)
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
  const { x } = shortcutsOf(new Remarks([{ id: 'x', label: () => '', icon: null, shortcut: 'x', run: () => {} }]))
  assert.equal(x!({ doc: editor.state.doc, selection: TextSelection.create(editor.state.doc, 1) }), false)
})

test('what is offered for selected text is in the order it is meant to be in, whoever is there first', () => {
  const remarks = new Remarks()
  const action = (id: string, order?: number) => ({ id, label: () => id, icon: null, run: () => {}, ...order === undefined ? {} : { order } })
  const takeBack = remarks.offer(action('last', 1))
  remarks.offer(action('first'), action('second'))
  remarks.offer(action('third'))
  assert.deepEqual(remarks.offered().map(({ id }) => id), ['first', 'second', 'third', 'last'])
  takeBack()
  assert.deepEqual(remarks.offered().map(({ id }) => id), ['first', 'second', 'third'])
})

test('who has stopped listening hears nothing', () => {
  const { remarks } = commented(NOTE, '一周')
  let count = 0
  remarks.subscribe(() => { count += 1 })()
  remarks.activate('一周')
  assert.equal(count, 0)
})
