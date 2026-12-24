import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Editor } from '@tiptap/core'
import { undoDepth } from '@tiptap/pm/history'
import type { DecorationSet } from '@tiptap/pm/view'
import { activateChange, changeAt, changes, changesIn, revertChange, revertChanges, setBefore } from '../src/client/editor/changes.ts'
import { MarkdownDoc, isBlank } from '../src/client/editor/markdown.ts'
import { editorExtensions } from '../src/client/editor/schema.ts'
import { showBlocks } from '../src/client/editor/show.ts'
import { dispatchTheirs } from '../src/client/editor/undo.ts'
import { find, randomFrom, withPlugins } from './editor.ts'

/** An editor that shows `now`, and how it differs from `was`. */
function opened(was: string, now: string) {
  const editor = new Editor({ element: null, extensions: [...editorExtensions, changes], content: new MarkdownDoc(now).doc.toJSON() })
  withPlugins(editor)
  const before = new MarkdownDoc(was, editor.schema)
  setBefore(editor, before.doc)
  return {
    editor,
    before,
    list: () => changesIn(editor.state),
    texts: () => changesIn(editor.state).map(({ removed, added, restyled }) => restyled ? `~${removed}→${added}` : `${removed}→${added}`),
    /** What the file would say if it had been `was` all the time. */
    saved: () => before.save(editor.state.doc),
    type: (at: number, text: string) => { editor.view.dispatch(editor.state.tr.insertText(text, at)) },
    /** The classes of all marks, and the text that is marked. Of what was removed there is only a place. */
    marks: () => (editor.state.plugins.find(plugin => plugin.spec.key?.get(editor.state) !== undefined && 'hunks' in (plugin.spec.key.get(editor.state)!.getState(editor.state) as object ?? {}))!.props.decorations!.call({} as never, editor.state) as DecorationSet).find()
      .map(({ from, to, type }: { from: number; to: number; type?: { attrs?: { class: string } } }) => ({ from, name: type?.attrs?.class ?? 'removed', text: editor.state.doc.textBetween(from, to, '|') }))
      .sort((a, b) => a.from - b.from || Number(b.name === 'removed') - Number(a.name === 'removed')).map(({ name, text }) => `${name.replace('md-editor-', '')} ${text}`.trim()),
  }
}

/** What agents do to a text, and what a list says about it. A `~` stands before what only looks different. */
const CASES: [was: string, now: string, expected: string[]][] = [
  // Words, and in Chinese runs of characters.
  ['先在桌面端用一周，再放给所有人。\n', '先在桌面端用三天，再放给所有人。\n', ['一周→三天']],
  ['1. 备份\n2. 灰度 10%，观察 30 分钟\n3. 发布\n', '1. 备份\n2. 灰度 10%，观察一天\n3. 发布\n', ['30 分钟→一天']],
  ['今天发布新版本。\n', '明天上线新版本。\n', ['今天发布→明天上线']],
  ['The quick brown fox jumps over the lazy dog.\n', 'The quick red fox jumped over two lazy dogs.\n', ['brown→red', 'jumps→jumped', 'the→two', 'dog→dogs']],
  ['升级到 0.2.1 版，10:30 开始，见 plan.md\n', '升级到 0.2.2 版，11:30 开始，见 plans.md\n', ['0.2.1→0.2.2', '10:30→11:30', 'plan.md→plans.md']],
  ['- 灰度 10%\n- 看日志\n- 全量\n', '- 灰度 30%\n- 看日志和报警\n- 全量发布\n', ['10→30', '→和报警', '→发布']],
  // A new sentence, and not the end of one and the start of the next.
  ['备份。灰度。\n', '备份。通知。灰度。\n', ['→通知。']],
  ['One. Three.\n', 'One. Two. Three.\n', ['→Two.']],
  // What was written anew has no words in common that anyone would look for.
  ['We should wait for the results before we ship anything to users.\n', 'Ship to ten percent of users first, then decide about the rest.\n', ['We should wait for the results before we ship anything to users→Ship to ten percent of users first, then decide about the rest']],
  ['这是旧的说明文字，内容是关于怎么安装插件的，一共有三步。\n', '安装插件只要一条命令，装完重启就能用，不需要再改配置。\n', ['这是旧的说明文字，内容是关于怎么安装插件的，一共有三步。→安装插件只要一条命令，装完重启就能用，不需要再改配置。']],
  // Blocks, items and rows.
  ['# a\n\nb\n\nc\n', '# a\n\nc\n\nnew\n', ['b→', '→new']],
  ['- a\n- b\n- c\n', '- a\n- new\n- c\n- d\n', ['b→new', '→d']],
  ['- a\n- b\n', '- a\n  - b\n', ['→b', 'b→']],
  ['x\n', 'x\n\n```js\nlet a\n```\n\n---\n\n| a |\n| - |\n| 1 |\n', ['→let a ——— a 1']],
  ['| a | b |\n| - | - |\n| 1 | 2 |\n| 3 | 4 |\n', '| a | b |\n| - | - |\n| 1 | 9 |\n| 5 | 6 |\n| 3 | 4 |\n', ['2→9', '→5 | 6']],
  ['| a | b |\n| - | - |\n| 1 | 2 |\n', '| a | b | c |\n| - | - | - |\n| 1 | 2 | 3 |\n', ['a | b 1 | 2→a | b | c 1 | 2 | 3']],
  ['```js\nlet a = 1\nlet b = 2\n}\n```\n', '```js\nlet a = 1\nlet c = 0\nlet b = 3\n}\n```\n', ['→let c = 0', '2→3']],
  ['a ![one](x/a.png)\n', 'a ![one](x/b.png)\n', ['x/a.png→x/b.png']],
  ['a\n\n![](x/a.png)\n', 'a\n', ['a.png→']],
  // The same words in another form.
  ['一句要加粗的话在这里\n', '一句**要加粗**的话在这里\n', ['~要加粗→要加粗']],
  ['# t\n\nx\n', '## t\n\nx\n', ['~# t→## t']],
  ['- [ ] a\n- [x] b\n', '- [x] a\n- [x] b\n', ['~☐ a→☑ a']],
  ['```js\nx\n```\n', '```ts\nx\n```\n', ['~js→ts']],
  ['see [x](https://a.b)\n', 'see [x](https://c.d)\n', ['~https://a.b→https://c.d']],
  ['颜色 <span style="color:red">红</span>\n', '颜色 <span style="color:blue">红</span>\n', ['~红→红']],
  ['- a\n- b\n', '- [ ] a\n- [ ] b\n', ['~a b→a b']],
  ['> 引用一句话\n', '引用一句话\n', ['~引用一句话→引用一句话']],
  ['Use `npm` here now\n', 'Use `pnpm` here **now** please\n', ['npm→pnpm', '~now→now', '→please']],
  // Where the lines of a paragraph end is one thing, however many there are.
  ['one\ntwo\n', 'one two\n', ['↵→␣']],
  ['one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\n', 'one two\nthree four\nfive six\nseven eight\n', ['~two three four five six seven→two three four five six seven']],
  // From nothing, and to nothing.
  ['', 'x\n\ny\n', ['→x y']],
  ['x\n\ny\n', '', ['x y→']],
  ['x\n', 'x\n', []],
]

test('changes read like a person would tell them', () => {
  for (const [was, now, expected] of CASES) assert.deepEqual(opened(was, now).texts(), expected, `${JSON.stringify(was)} → ${JSON.stringify(now)}`)
})

/** Take changes back until there are none, and see that the text is what it was. */
function assertReverts(was: string, now: string, next?: (left: number) => number): void {
  const name = `${JSON.stringify(was)} → ${JSON.stringify(now)}`
  const { editor, before, list, saved } = opened(was, now)
  if (next === undefined) revertChanges(editor)
  while (list().length > 0) {
    const others = list().map(({ id }) => id)
    const [id] = others.splice(next?.(others.length) ?? 0, 1)
    assert.ok(revertChange(editor, id!))
    assert.deepEqual(list().map(({ id }) => id), others, name)
    editor.state.doc.check()
  }
  editor.state.doc.check()
  const [found, wanted] = [editor.state.doc, before.doc].map(doc => doc.children.filter(node => !isBlank(node)).map(node => node.toJSON()))
  assert.deepEqual(found, wanted, name)
  assert.equal(saved(), was, name)
}

test('taking every change back, at once or one by one, gives the text from before', () => {
  for (const [was, now] of CASES) {
    for (const [a, b] of [[was, now], [now, was]] as const) {
      assertReverts(a, b)
      assertReverts(a, b, () => 0)
      assertReverts(a, b, left => left - 1)
    }
  }
})

test('taking changes back gives the text from before in documents of all kinds', () => {
  const random = randomFrom(11)
  const pick = <Item>(items: readonly Item[]): Item => items[Math.floor(random() * items.length)]!
  const words = ['备份', '灰度', '发布', '日志', 'the', 'plan', '10%', '，', '。', ' ', ' ', '**粗**', '`npm i`', '[链接](https://a.b)', '*斜*', '![图](a.png)', '[^1]', '<mark>亮</mark>']
  const sentence = (): string => Array.from({ length: 1 + Math.floor(random() * 9) }, () => pick(words)).join('').trim() || 'x'
  const some = <Item>(make: () => Item): Item[] => Array.from({ length: 1 + Math.floor(random() * 4) }, make)
  const item = (depth: number): string => {
    const sign = pick(['-', '- [ ]', '- [x]'])
    const inner = depth < 2 && random() < 0.25 ? `\n${some(() => `  ${item(depth + 1).replaceAll('\n', '\n  ')}`).join('\n')}` : ''
    return `${sign} ${sentence()}${inner}`
  }
  const block = (): string => pick([
    sentence, sentence, sentence,
    () => `${'#'.repeat(1 + Math.floor(random() * 3))} ${sentence()}`,
    () => some(() => item(0)).join('\n'),
    () => some(sentence).map((text, at) => `${at + 1}. ${text}`).join('\n'),
    () => some(sentence).map(text => `> ${text}`).join('\n>\n'),
    () => `\`\`\`${pick(['', 'js', 'ts'])}\n${some(() => pick(['let a = 1', 'let b', '}', '', 'return'])).join('\n')}\n\`\`\``,
    () => { const width = 1 + Math.floor(random() * 3); const row = (): string => `| ${Array.from({ length: width }, () => pick(['a', '备份', '**b**', '1'])).join(' | ')} |`; return [row(), `|${' - |'.repeat(width)}`, ...some(row)].join('\n') },
    () => '---',
    () => some(sentence).join('\n'),
  ])()
  const change = (text: string): string => pick([
    () => text.replace(pick(words), () => pick(words)),
    () => text.replace(/[\p{L}]+/u, found => `${found}${pick(words)}`),
    () => { const lines = text.split('\n'); lines.splice(Math.floor(random() * lines.length), 1); return lines.join('\n') },
    () => { const lines = text.split('\n'); lines.splice(Math.floor(random() * lines.length), 0, pick(lines)); return lines.join('\n') },
    () => text.replace('[ ]', '[x]').replace('js', 'ts').replace(/^#/, '##'),
    () => text.replace(/\p{L}+/u, '**$&**'),
    block,
  ])()
  let most = 0
  for (let round = 0; round < 600; round += 1) {
    const before = Array.from({ length: Math.floor(random() * 13) }, block)
    const after = before.flatMap((text) => {
      const kind = random()
      return kind < 0.5 ? [text] : kind < 0.8 ? [change(text)] : kind < 0.87 ? [] : kind < 0.94 ? [text, block()] : [block(), text]
    })
    if (random() < 0.1) after.reverse()
    const [was, now] = [before, after].map(blocks => blocks.length === 0 ? '' : `${blocks.join('\n\n')}\n`) as [string, string]
    // A text that comes back from the editor as another one says nothing about changes.
    assertReverts(was, now)
    assertReverts(was, now, left => Math.floor(random() * left))
    most = Math.max(most, opened(was, now).list().length)
  }
  assert.ok(most > 8, String(most))
})

test('each change stands under its heading and at its place', () => {
  const { editor, list } = opened('# 计划\n\n一周\n\n## 步骤\n\n- 一\n- 看日志\n', '# 计划\n\n三天\n\n## 步骤\n\n- 一\n- 看日志和报警\n')
  assert.deepEqual(list().map(({ heading, from, to }) => [heading, editor.state.doc.textBetween(from, to)]), [['计划', '三天'], ['步骤', '和报警']])
  const [first, second] = list()
  assert.equal(changeAt(editor.state, find(editor.state.doc, '三天') + 1), first)
  assert.equal(changeAt(editor.state, find(editor.state.doc, '和报警')), second)
  assert.equal(changeAt(editor.state, 1), undefined)
})

test('what was added is marked, and what was removed stands right before it', () => {
  const { editor, marks, list } = opened('a 一周 b\n\n- x\n- y\n\ngone\n\n| a |\n| - |\n| 1 |\n', 'a 三天 b\n\n- x\n- [link](https://a.b)\n- y\n\n| a |\n| - |\n| 1 |\n| 2 |\n')
  assert.deepEqual(marks(), ['removed', 'added 三天', 'added-block link', 'removed', 'added-block 2'])
  activateChange(editor, list()[0]!.id)
  assert.deepEqual(marks().slice(0, 2), ['removed', 'added is-active 三天'])
  activateChange(editor, undefined)
  assert.deepEqual(marks().slice(0, 2), ['removed', 'added 三天'])
  // Another form has nothing to strike out.
  assert.deepEqual(opened('a b\n\n# c\n', 'a **b**\n\n## c\n').marks(), ['restyled b', 'restyled c'])
})

test('typing moves the marks along and is not marked itself', () => {
  const { editor, list, texts, marks, type } = opened('a 一周 b\n\nc gone d\n\ne\n', 'a 三天 b\n\nc d\n\ne\n\nnew\n')
  const ids = list().map(({ id }) => id)
  const at = find(editor.state.doc, '三天')
  type(at + 2, 'X')
  type(at, 'Y')
  assert.deepEqual(marks().slice(0, 2), ['removed', 'added 三天'])
  assert.equal(editor.state.doc.firstChild!.textContent, 'a Y三天X b')
  // Within what was added it is a part of it.
  type(find(editor.state.doc, '三天') + 1, '五')
  assert.deepEqual(texts(), ['一周→三五天', 'gone→', '→new'])
  type(find(editor.state.doc, 'e'), '!')
  // An added block that is parted is still marked as a whole.
  editor.chain().setTextSelection(find(editor.state.doc, 'new') + 1).splitBlock().run()
  assert.deepEqual(marks().slice(-2), ['added-block n', 'added-block ew'])
  assert.deepEqual(list().map(({ id }) => id), ids)
  revertChanges(editor)
  assert.deepEqual(editor.state.doc.children.map(node => node.textContent), ['a Y一周X b', 'c gone d', '!e'])
})

test('the list is another one only when something in it is', () => {
  const { editor, list, type } = opened('a 一周 b\n\nend\n', 'a 三天 b\n\nend\n')
  const first = list()
  type(find(editor.state.doc, 'end') + 3, '!')
  assert.equal(list(), first)
  type(1, '!')
  assert.notEqual(list(), first)
  assert.equal(list()[0]!.id, first[0]!.id)
})

test('a change is gone once the user has deleted it or put it back by hand', () => {
  const { editor, texts, marks } = opened('a 一周 b\n\n- [ ] x\n\ny gone z\n\nend\n', 'a 三天 b\n\n- [x] x\n\ny z\n\nend\n\nnew\n')
  assert.deepEqual(texts(), ['一周→三天', '~☐ x→☑ x', 'gone→', '→new'])
  const at = find(editor.state.doc, '三天')
  editor.view.dispatch(editor.state.tr.delete(at, at + 2))
  assert.deepEqual(texts(), ['~☐ x→☑ x', 'gone→', '→new'])
  editor.state.doc.descendants((node, position) => { if (node.type.name === 'taskItem') editor.view.dispatch(editor.state.tr.setNodeMarkup(position, undefined, { ...node.attrs, checked: false })) })
  assert.deepEqual(texts(), ['gone→', '→new'])
  // Next to where something was, there is still the place.
  const place = find(editor.state.doc, 'y z')
  editor.view.dispatch(editor.state.tr.delete(place + 2, place + 3))
  editor.view.dispatch(editor.state.tr.delete(place, place + 1).insertText('xx', place))
  assert.deepEqual(texts(), ['gone→', '→new'])
  assert.deepEqual(marks(), ['removed', 'added-block new'])
  editor.view.dispatch(editor.state.tr.delete(place, find(editor.state.doc, 'end')))
  assert.deepEqual(texts(), ['→new'])
})

test('an undo brings a change that was taken back into the text again, in one step', () => {
  const { editor, type } = opened('# a\n\n一周 b\n\ngone\n', '## a\n\n三天 b\n\nnew one\n')
  const { doc } = editor.state
  type(1, '!')
  const typed = editor.state.doc
  revertChanges(editor)
  assert.equal(undoDepth(editor.state), 2)
  assert.equal(changesIn(editor.state).length, 0)
  editor.commands.undo()
  assert.ok(editor.state.doc.eq(typed))
  editor.commands.undo()
  assert.ok(editor.state.doc.eq(doc))
})

test('an agent goes on while its changes are shown', () => {
  const { editor, before, list, texts } = opened('a 一周 b\n\nc\n\nd\n', 'a 三天 b\n\nc\n\nd\n')
  const { id } = list()[0]!
  const { tr } = editor.state
  showBlocks(tr, new MarkdownDoc('top\n\na 三天 b\n\nc\n\nd d\n', editor.schema).doc.children)
  dispatchTheirs(editor, tr)
  assert.deepEqual(texts(), ['一周→三天'])
  setBefore(editor, before.doc)
  assert.deepEqual(texts(), ['→top', '一周→三天', '→d'])
  assert.equal(list()[1]!.id, id)
  const known = list()
  setBefore(editor, before.doc)
  assert.equal(list(), known)
  assert.equal(undoDepth(editor.state), 0)
  setBefore(editor, undefined)
  assert.deepEqual(list(), [])
})

test('in a long document few changes are found one by one, and very many do not hold up the page', () => {
  const lines = Array.from({ length: 2000 }, (_, at) => at % 7 === 0 ? `## 第 ${at} 节` : at % 5 === 0 ? `- 第 ${at} 项要做的事\n- 还有 ${at * 3} 项` : `第 ${at} 段说明为什么要这样做，还有别的办法，但都要花更多时间。See step ${at} for more about it and what comes next.`)
  const compared = (change: (line: string, at: number) => string): number => {
    const { editor, before, list } = opened(`${lines.join('\n\n')}\n`, `${lines.map(change).join('\n\n')}\n`)
    setBefore(editor, undefined)
    const start = performance.now()
    setBefore(editor, before.doc)
    const ms = performance.now() - start
    assert.ok(ms < 2000, String(ms))
    return list().length
  }
  assert.equal(compared((line, at) => at % 250 === 1 ? line.replace('更多时间', '两天') : line), lines.filter((line, at) => at % 250 === 1 && line.includes('更多时间')).length)
  // A word that is another one everywhere, and nothing that is the same.
  assert.equal(compared(line => line.replace('办法', '方案').replace('step', 'part')), lines.filter(line => line.includes('办法')).length * 2)
  assert.ok(compared((_, at) => `Something else altogether, number ${at}.`) > 0)
})

test('a click on words in a block that is another one too is for the words', () => {
  const { editor } = opened('# 发布计划\n', '## 发布安排\n')
  assert.equal(changeAt(editor.state, find(editor.state.doc, '安排') + 1)!.added, '安排')
})

test('taking back is a step of its own', () => {
  const { editor, list, type } = opened('a 一周 b\n', 'a 三天 b\n')
  type(find(editor.state.doc, '三天') + 2, '半')
  revertChange(editor, list()[0]!.id)
  assert.equal(editor.state.doc.textContent, 'a 一周半 b')
  editor.commands.undo()
  assert.equal(editor.state.doc.textContent, 'a 三天半 b')
})

test('nothing is drawn any more of a change that is taken back', () => {
  const { editor, list, marks } = opened('a 一周 b\n\nc 旧 d\n', 'a 三天 b\n\nc 新 d\n')
  revertChange(editor, list()[0]!.id)
  assert.deepEqual(marks(), ['removed', 'added 新'])
})

test('two removals with nothing left between them are put back in order', () => {
  const { editor, list } = opened('a gone b lost c\n', 'a b c\n')
  const at = find(editor.state.doc, 'b ')
  editor.view.dispatch(editor.state.tr.delete(at, at + 2))
  assert.equal(list().length, 2)
  revertChange(editor, list()[1]!.id)
  revertChange(editor, list()[0]!.id)
  assert.equal(editor.state.doc.textContent, 'a gone lost c')
})

test('a heading whose level is put back by hand is no change', () => {
  const { editor, texts } = opened('# t\n\nx\n', '## t\n\nx\n')
  editor.chain().setTextSelection(1).toggleHeading({ level: 1 }).run()
  assert.deepEqual(texts(), [])
})

test('nor is one that has become another kind of block', () => {
  const { editor, texts } = opened('# t\n\nx\n', '## t\n\nx\n')
  editor.chain().setTextSelection(1).setParagraph().run()
  assert.deepEqual(texts(), [])
})

test('removed rows of a table are drawn as rows', () => {
  assert.deepEqual(opened('| a |\n| - |\n| 1 |\n| 2 |\n| 3 |\n', '| a |\n| - |\n| 1 |\n').marks(), ['removed', 'removed'])
})

test('another text removed at the same place is another change', () => {
  const { editor, list, texts } = opened('a 一周 b\n', 'a 三天 b\n')
  const { id } = list()[0]!
  setBefore(editor, new MarkdownDoc('a 两年 b\n', editor.schema).doc)
  assert.deepEqual(texts(), ['两年→三天'])
  assert.notEqual(list()[0]!.id, id)
})

test('a heading above that has another name is told', () => {
  const { editor, before, list } = opened('# 发布计划\n\n一周\n', '# 发布计划\n\n三天\n')
  const { tr } = editor.state
  showBlocks(tr, new MarkdownDoc('# 发布步骤\n\n三天\n', editor.schema).doc.children)
  dispatchTheirs(editor, tr)
  setBefore(editor, before.doc)
  assert.deepEqual(list().map(({ heading }) => heading), ['发布步骤', '发布步骤'])
})

test('a new heading is listed under the one above it', () => {
  assert.deepEqual(opened('# 一\n\n内容\n', '# 一\n\n内容\n\n## 二\n\n新\n').list().map(({ heading }) => heading), ['一'])
})

test('a paragraph that has only got longer is not written anew', () => {
  assert.deepEqual(opened('先跑一遍测试。\n', '先跑一遍测试。发布之前还要更新接口文档，写好公告，再告诉所有用过旧版本的人怎么升级，以及出了问题找谁。\n').texts(), ['→发布之前还要更新接口文档，写好公告，再告诉所有用过旧版本的人怎么升级，以及出了问题找谁。'])
})

test('lines of code are changes of their own', () => {
  assert.deepEqual(opened('```js\nx1\ny1\n```\n', '```js\nx2\ny2\n```\n').texts(), ['x1→x2', 'y1→y2'])
})

test('of two pictures side by side the right one is told and put back', () => {
  const [was, now] = ['![a](a.png)![b](b.png) x\n', '![a](a.png) x\n']
  const { editor, saved, texts } = opened(was, now)
  assert.deepEqual(texts(), ['b→'])
  revertChanges(editor)
  assert.equal(saved(), was)
})

test('signs of two halves are not cut', () => {
  assert.deepEqual(opened('a🟢\n', 'a🟢 🟢\n').texts(), ['→🟢'])
})

test('a paragraph with little left of it is one change', () => {
  assert.equal(opened('aa k1 b1 b2 b3 b4 b5 b6 k2 cc k3 d1 d2 d3 d4 d5 d6 k4 ee\n', 'xx k1 y1 y2 y3 y4 y5 y6 k2 zz k3 w1 w2 w3 w4 w5 w6 k4 vv\n').texts().length, 1)
})

test('words in bold far from each other are two changes', () => {
  assert.deepEqual(opened('a b c d e f\n', 'a **b** c d **e** f\n').texts(), ['~b→b', '~e→e'])
})

test('no more is drawn of removed text than can be read', () => {
  const made: { name: string; children: unknown[] }[] = []
  const createElement = (name: string) => { const element = { name, children: [] as unknown[], classList: { add: () => {} }, dataset: {}, append(...items: unknown[]) { this.children.push(...items) } }; made.push(element); return element }
  Object.assign(globalThis, { document: { createElement } })
  const { editor } = opened(`x\n\n${Array.from({ length: 3000 }, (_, at) => `Line ${at}.`).join('\n\n')}\n`, 'x\n')
  const set = editor.state.plugins.map(plugin => plugin.props.decorations?.call(plugin, editor.state) as DecorationSet | undefined).find(set => (set?.find().length ?? 0) > 0)!
  ;(set.find()[0] as unknown as { type: { toDOM: () => void } }).type.toDOM()
  assert.ok(made.length < 1000, String(made.length))
})

test('words side by side in bold are one change', () => {
  assert.deepEqual(opened('a b c d\n', 'a **b** **c** d\n').texts(), ['~b c→b c'])
})

test('the change that is set off stays so while an agent goes on', () => {
  const { editor, before, list, marks } = opened('a 一周 b\n\nd\n', 'a 三天 b\n\nd\n')
  activateChange(editor, list()[0]!.id)
  const { tr } = editor.state
  showBlocks(tr, new MarkdownDoc('a 三天 b\n\nd d\n', editor.schema).doc.children)
  dispatchTheirs(editor, tr)
  setBefore(editor, before.doc)
  assert.deepEqual(marks(), ['removed', 'added is-active 三天', 'added d'])
})

test('a table with another column is drawn as another table', () => {
  assert.deepEqual(opened('| a | b |\n| - | - |\n| 1 | 2 |\n', '| a | b | c |\n| - | - | - |\n| 1 | 2 | 3 |\n').marks(), ['removed', 'added-block a|b|c|1|2|3'])
})
