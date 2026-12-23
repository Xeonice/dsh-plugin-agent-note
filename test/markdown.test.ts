import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Fragment, Slice, type Node } from '@tiptap/pm/model'
import { Transform } from '@tiptap/pm/transform'
import { NoteMarkdown, changeBetween } from '../src/client/editor/markdown.ts'
import { randomFrom } from './editor.ts'

/** What saves after typing `text` at the end of top-level block `at`. */
function typeInto(source: string, at: number, text: string): string {
  const note = new NoteMarkdown(source)
  return note.save(insertText(note.doc, at, text))
}

function insertText(doc: Node, at: number, text: string): Node {
  let end: number | undefined
  let start = 0
  for (let index = 0; index < at; index += 1) start += doc.child(index).nodeSize
  const block = doc.child(at)
  if (block.isTextblock) end = start + 1 + block.content.size
  else block.descendants((node, position) => { if (node.isTextblock) end = start + 1 + position + 1 + node.content.size })
  assert.ok(end !== undefined, `block ${at} has no text`)
  return doc.replace(end, end, new Slice(Fragment.from(doc.type.schema.text(text)), 0, 0))
}

const kinds = (source: string): string[] => new NoteMarkdown(source).doc.children.map(node => node.type.name)

test('opening and saving gives back the same bytes', () => {
  for (const source of [
    '', '\n', 'no line break at the end', '---\na: 1\n---\n', '---\na: 1\n---', '---\r\na: 1\r\n---\r\n\r\ntext\r\n',
    '# a\r\n\r\n- b\r\n- c\r\n\r\n| x | y |\r\n|---|:-:|\r\n| 1 | 2 |\r\n', 'a\n\n\n\nb\n\n\n', '\n\n# a\n', '\uFEFF# a\n\nb\n',
    'A\n===\n\nB\n---\n', '* a\n\n* b\n\n  c\n', '1. a\n1. b\n', '1. a\n2. b\n\n3) c\n', '- [ ] a\n- [X] b\n  - [ ] c\n', '- [ ] a\n- b\n',
    '|a|b|\n|--|:-:|\n|`x\\|y`|1\\|2|\n', '~~~js title="a"\n`x`\n~~~\n', '    indented\n\n    code\n', '> [!NOTE]\n> a\n> - b\n', '> a\nlazy\n',
    '<details>\n<summary>s</summary>\n\nin **side**\n\n</details>\n', 'a <kbd>b</kbd> c\n', '<!-- c -->\n', 'a[^1]\n\n[^1]: note\n',
    '[a][ref]\n\n[ref]: https://a.b "t"\n', '![i](./a.png "t")\n', 'a\\\nb  \nc\n', '<https://a.b> https://c.d/e_f\n', '$$\nx_1^2\n$$\n',
  ]) {
    const note = new NoteMarkdown(source)
    assert.equal(note.save(note.doc), source)
  }
})

test('typing changes the line it happens on and no other', () => {
  const table = '| 名   | b    |\n| ---- | :--: |\n| 1    | 2    |\n| 3    | 4    |\n'
  for (const [source, at, expected] of [
    ['a\n\nb_c 1 * 2\nd -> e & f\n\nc\n', 1, 'a\n\nb_c 1 * 2\nd -> e & fX\n\nc\n'],
    ['* a\n* b_c\n* d\n', 0, '* a\n* b_c\n* dX\n'],
    ['1. a\n1. b\n1. c\n', 0, '1. a\n1. b\n1. cX\n'],
    ['- a\n    - b\n    - c\n- d\n', 0, '- a\n    - b\n    - c\n- dX\n'],
    ['- [ ] a\n- [x] b\n', 0, '- [ ] a\n- [x] bX\n'],
    ['> [!TIP] t\n> 1 * 2\n> end\n', 0, '> [!TIP] t\n> 1 * 2\n> endX\n'],
    ['```js title="a.js"\nx\n```\n', 0, '```js title="a.js"\nxX\n```\n'],
    ['~~~\nx\n~~~\n', 0, '~~~\nxX\n~~~\n'],
    ['a[^1] _b_ __c__\nd\n\n[^1]: note\n', 0, 'a[^1] _b_ __c__\ndX\n\n[^1]: note\n'],
    ['---\na: 1\n---\n\ntext\n', 1, '---\na: 1\n---\n\ntextX\n'],
    ['a\r\n\r\nb\r\n', 1, 'a\r\n\r\nbX\r\n'],
    ['# a\ntext\n', 0, '# aX\ntext\n'],
  ] as const) assert.equal(typeInto(source, at, 'X'), expected)
  const lines = typeInto(table, 0, 'X').split('\n')
  assert.deepEqual([...lines.slice(0, 3), lines[3]!.replace(/\s+/g, ''), lines[4]], [...table.split('\n').slice(0, 3), '|3|4X|', ''])
})

test('what the editor has no rich form for is shown as source, not dropped', () => {
  assert.deepEqual(kinds('---\na: 1\n---\n\n# t\n'), ['markdownSource', 'heading'])
  assert.deepEqual(kinds('<details>\n<summary>s</summary>\n\nx\n\n</details>\n'), ['markdownSource', 'paragraph', 'markdownSource'])
  assert.deepEqual(kinds('a <kbd>b</kbd>\n\nc\n'), ['markdownSource', 'paragraph'])
  assert.deepEqual(kinds('[a]: ./a\n[b]: ./b\n'), ['markdownSource'])
  assert.equal(typeInto('<b>x</b> * y\n\nz\n', 0, ' <i>'), '<b>x</b> * y <i>\n\nz\n')
})

test('text that only looks like Markdown stays text', () => {
  for (const typed of ['# a', '- a', '+ a', '1. a', '1) a', '> a', '---', '*a*', '_a_', '`a`', '[a](b)', '<b>a</b>', '&amp;', '~~a~~', '![a](b)', '===', '| a |']) {
    const note = new NoteMarkdown('')
    const { schema } = note.doc.type
    const doc = schema.node('doc', null, [schema.node('paragraph', null, [schema.text(typed)])])
    const reopened = new NoteMarkdown(note.save(doc)).doc
    assert.equal(reopened.childCount, 1, typed)
    assert.equal(reopened.firstChild!.type.name, 'paragraph', `${typed} -> ${note.save(doc)}`)
    assert.equal(reopened.textContent, typed)
  }
  const note = new NoteMarkdown('a\n')
  assert.equal(note.save(insertText(note.doc, 0, ' -> b & c_d [x] 2 * 3')), 'a -> b & c_d [x] 2 * 3\n')
})

test('marks survive next to Chinese punctuation', () => {
  const { schema } = new NoteMarkdown('').doc.type
  const written = (...parts: [text: string, ...marks: string[]][]): string => {
    const doc = schema.node('doc', null, [schema.node('paragraph', null, parts.map(([text, ...marks]) => schema.text(text, marks.map(mark => schema.mark(mark)))))])
    const saved = new NoteMarkdown('').save(doc)
    const reopened = new NoteMarkdown(saved).doc
    assert.equal(reopened.textContent, doc.textContent)
    for (const mark of new Set(parts.flatMap(([, ...marks]) => marks))) assert.ok(reopened.rangeHasMark(0, reopened.content.size, schema.marks[mark]!), saved)
    return saved.trimEnd()
  }
  assert.equal(written(['这是'], ['重点。', 'bold'], ['还有']), '这是**重点**。还有')
  assert.equal(written(['这是'], ['“重点”', 'italic'], ['还有']), '这是“*重点*”还有')
  assert.equal(written(['这是'], ['重点！', 'strike'], ['还有']), '这是~~重点~~！还有')
  assert.equal(written(['重点。', 'bold'], ['（还有）']), '**重点。**（还有）')
  assert.equal(written(['重点。', 'bold']), '**重点。**')
  assert.equal(written(['a'], [' b ', 'bold'], ['c']), 'a **b** c')
  written(['一'], ['二。', 'bold'], ['三。', 'bold', 'italic'], ['四'])
})

test('a bare address is written as one', () => {
  const { schema } = new NoteMarkdown('').doc.type
  for (const [text, href, expected] of [
    ['https://a.b/c_d?e=1', 'https://a.b/c_d?e=1', '<https://a.b/c_d?e=1>'],
    ['https://a.b/*x*&y=[1]', 'https://a.b/*x*&y=[1]', '<https://a.b/*x*&y=[1]>'],
    ['https://a.b/?x&amp;y', 'https://a.b/?x&amp;y', undefined],
    ['https://a.b/x y', 'https://a.b/x y', undefined],
    ['text', 'https://a.b', '[text](https://a.b)'],
    ['text', 'https://a.b/1) (2', undefined],
    ['text', 'https://a.b/(1)', undefined],
  ] as const) {
    const doc = schema.node('doc', null, [schema.node('paragraph', null, [schema.text('见 '), schema.text(text, [schema.mark('link', { href })]), schema.text(' 。')])])
    const saved = new NoteMarkdown('').save(doc)
    if (expected !== undefined) assert.equal(saved, `见 ${expected} 。\n`)
    const link = new NoteMarkdown(saved).doc.firstChild!.child(1)
    assert.deepEqual([link.text, link.marks[0]?.attrs.href], [text, href], saved)
  }
})

test('a line break in a table cell stays one', () => {
  const source = '| a | b |\n| --- | --- |\n| 1<br>2 | 3 |\n'
  assert.deepEqual(kinds(source), ['table'])
  assert.match(typeInto(source, 0, 'X'), /^\| a \| b \|\n\| --- \| --- \|\n\| 1<br>2 *\| 3X *\|\n$/)
})

test('code keeps a fence longer than any inside it', () => {
  const note = new NoteMarkdown('a\n')
  const { schema } = note.doc.type
  const code = schema.node('codeBlock', { language: 'md' }, [schema.text('```js\nx\n```')])
  const saved = note.save(schema.node('doc', null, [note.doc.firstChild!, code]))
  assert.equal(saved, 'a\n\n````md\n```js\nx\n```\n````\n')
})

test('empty lines are not saved, and a rule on line one is not frontmatter', () => {
  const note = new NoteMarkdown('a\n')
  const { schema } = note.doc.type
  const empty = schema.node('paragraph')
  assert.equal(note.save(schema.node('doc', null, [note.doc.firstChild!, empty, empty])), 'a\n')
  assert.equal(note.save(schema.node('doc', null, [empty])), '')
  const rule = schema.node('horizontalRule')
  assert.equal(note.save(schema.node('doc', null, [rule, note.doc.firstChild!, rule])), '***\n\na\n\n---\n')
})

/** A paragraph from pieces of text with their marks; `link` stands for a link to https://a.b. */
function paragraphOf(...parts: [text: string, ...marks: string[]][]): Node {
  const { schema } = new NoteMarkdown('').doc.type
  return schema.node('doc', null, [schema.node('paragraph', null, parts.map(([text, ...marks]) =>
    schema.text(text, marks.map(mark => schema.mark(mark, mark === 'link' ? { href: 'https://a.b' } : null)))))])
}

/** Put `change` into the note and read the file it makes. */
function reopen(source: string, change: (doc: Node) => Node): { saved: string; doc: Node } {
  const note = new NoteMarkdown(source)
  const saved = note.save(change(note.doc))
  return { saved, doc: new NoteMarkdown(saved).doc }
}

/** Where `text` starts in the document. */
function find(doc: Node, text: string): number {
  let found: number | undefined
  doc.descendants((node, position) => { if (node.isText && node.text!.includes(text)) found ??= position + node.text!.indexOf(text) })
  assert.ok(found !== undefined, text)
  return found
}
const remove = (doc: Node, text: string): Node => new Transform(doc).delete(find(doc, text), find(doc, text) + text.length).doc
const split = (doc: Node, before: string, depth: number): Node => new Transform(doc).split(find(doc, before), depth).doc

test('marks that Markdown can write together open as text, not as source', () => {
  for (const line of [
    '- **`src/a.ts`**: add guard', '- See [`src/c.ts`](src/c.ts).', '- *see `x`*', '- **[a](https://a.b)** and *[a](https://a.b)*', '- ~~**a**~~', '- [**a** b](https://a.b)',
    '- **see [the `x` page](https://a.b)**',
  ]) {
    assert.deepEqual(kinds(line), ['bulletList'], line)
    // Editing one item leaves the others as they are.
    assert.equal(typeInto(`${line}\n- b\n`, 0, 'X'), `${line}\n- bX\n`)
  }
  assert.deepEqual(kinds('| **`b`** | c |\n| --- | --- |\n| 1 | 2 |\n'), ['table'])
})

test('marks next to Chinese text are written where Markdown can read them', () => {
  for (const [parts, expected] of [
    [[['请'], ['查看', 'bold'], ['文档', 'link', 'bold'], ['了解']], '请**查看**[文档](https://a.b)了解'],
    [[['请查看'], ['文档', 'link', 'bold'], ['了解', 'bold'], ['详情']], '请查看[文档](https://a.b)**了解**详情'],
    [[['请'], ['文档', 'link', 'bold'], ['了解']], '请[**文档**](https://a.b)了解'],
    [[['这是'], ['旧的', 'strike'], ['重点', 'strike', 'bold'], ['内容']], '这是~~旧的~~**重点**内容'],
    [[['请运行'], ['npm', 'code', 'bold'], ['然后']], '请运行`npm`然后'],
    [[['请运行 '], ['npm', 'code', 'bold'], [' 然后']], '请运行 **`npm`** 然后'],
    [[['第一', 'bold'], ['重点', 'bold', 'italic'], ['第二', 'italic']], '**第一重点***第二*'],
    [[['a', 'code'], ['b', 'code', 'bold'], [' c', 'bold']], '`ab` **c**'],
  ] as [[string, ...string[]][], string][]) assert.equal(new NoteMarkdown('').save(paragraphOf(...parts)), `${expected}\n`)
})

test('a mark stays, whatever else is in its paragraph', () => {
  const { schema } = new NoteMarkdown('').doc.type
  const bold = schema.text('重点', [schema.mark('bold')])
  const text = (text: string, mark?: string): Node => schema.text(text, mark === undefined ? [] : [schema.mark(mark, mark === 'link' ? { href: 'https://a.b' } : null)])
  const line = schema.node('hardBreak')
  for (const [rest, expected] of [
    [[text(' 见 https://a.b/c 吧')], ' 见 https://a.b/c 吧'],
    [[text(' 见 www.a.com 吧')], ' 见 www.a.com 吧'],
    [[text(' 联系 a@b.com 吧')], ' 联系 a@b.com 吧'],
    [[text(' 甲'), line, line, text('乙')], ' 甲  \n\n乙'],
    [[text(' 运行 '), text('npm ', 'code'), text('吧')], ' 运行 `npm` 吧'],
    [[text(' 看 '), text('文档 ', 'link'), text('吧')], ' 看 [文档](https://a.b) 吧'],
    [[text(' 甲'), line], ' 甲'],
  ] as [Node[], string][]) {
    const saved = new NoteMarkdown('').save(schema.node('doc', null, [schema.node('paragraph', null, [bold, ...rest])]))
    assert.equal(saved.replace(/ *\n$/, ''), `**重点**${expected}`)
  }
  // Selecting across a line break marks the break as well.
  const across = [schema.text('一', [schema.mark('bold')]), schema.node('hardBreak', null, undefined, [schema.mark('bold')]), schema.text('二', [schema.mark('bold')])]
  assert.equal(new NoteMarkdown('').save(schema.node('doc', null, [schema.node('paragraph', null, across)])), '**一**  \n**二**\n')
})

test('a line break in a list item keeps the next line in the item', () => {
  const { schema } = new NoteMarkdown('').doc.type
  const item = (...lines: string[]): Node => schema.node('listItem', null, [schema.node('paragraph', null, lines.flatMap((line, at) =>
    [...at > 0 ? [schema.node('hardBreak')] : [], ...line === '' ? [] : [schema.text(line)]]))])
  const save = (list: Node): string => new NoteMarkdown('').save(schema.node('doc', null, [list]))
  assert.equal(save(schema.node('bulletList', null, [item('a', 'b')])), '- a  \n  b\n')
  assert.equal(save(schema.node('orderedList', { start: 9 }, [item('a', 'b'), item('c', 'd')])), '9. a  \n   b\n10. c  \n    d\n')
  const parted = save(schema.node('bulletList', null, [item('a', '', 'b'), item('c')]))
  assert.deepEqual(kinds(parted), ['bulletList'], parted)
})

test('no combination of marks changes the text', () => {
  const words = ['重点', '。', 'word', ' ', '，“', '10%', 'a_b', '!', ' x', '<b>', '*']
  const marks = ['bold', 'italic', 'strike', 'code', 'link']
  const random = randomFrom(3)
  for (let round = 0; round < Number(process.env.FUZZ_ROUNDS ?? 600); round += 1) {
    const doc = paragraphOf(['首'], ...Array.from({ length: 1 + Math.floor(random() * 6) }, (): [string, ...string[]] =>
      [words[Math.floor(random() * words.length)]!, ...marks.filter(() => random() < 0.3)]), ['尾'])
    const saved = new NoteMarkdown('').save(doc)
    assert.equal(new NoteMarkdown(saved).doc.textContent, doc.textContent, saved)
  }
})

test('code in a numbered list keeps its indent, however often the list is edited', () => {
  let text = '1. Add:\n\n   ```yaml\n   a:\n     b: 1\n   ```\n\n2. end\n'
  assert.deepEqual(kinds(text), ['orderedList'])
  for (let round = 1; round <= 3; round += 1) {
    text = typeInto(text, 0, '!')
    assert.equal(text, `1. Add:\n\n   \`\`\`yaml\n   a:\n     b: 1\n   \`\`\`\n\n2. end${'!'.repeat(round)}\n`)
  }
  assert.deepEqual(kinds('1. a\n   - x\n\n   more\n2. b\n'), ['orderedList'])
})

test('a list item that would start with a space keeps what it holds', () => {
  assert.equal(reopen('- foo bar\n  - x\n- z\n', doc => split(doc, ' bar', 2)).saved, '- foo\n- bar\n  - x\n- z\n')
  // Three spaces are a common way to indent below `- `.
  assert.deepEqual(kinds('- foo\n\n   bar\n- z\n'), ['bulletList'])
  const { doc } = reopen('- foo bar\n\n  ```sh\n  npm i\n  ```\n- z\n', doc => remove(doc, 'foo'))
  assert.deepEqual(doc.children.map(node => node.type.name), ['bulletList'])
  assert.equal(reopen('a\n', doc => insertText(doc.type.schema.node('doc', null, [doc.type.schema.node('paragraph')]), 0, '    b')).saved, 'b\n')
})

test('the wide spaces of Chinese text stay', () => {
  assert.equal(typeInto('　　第一行\n　　第二行\n', 0, 'X'), '　　第一行\n　　第二行X\n')
  assert.equal(typeInto('- 　一\n- 二\n', 0, 'X'), '- 　一\n- 二X\n')
  assert.equal(typeInto('| 姓　名 | 数 |\n|---|---|\n| 张　三 | 1 |\n| 李　四 | 2 |\n', 0, 'X').split('\n').slice(0, 3).join('\n'), '| 姓　名 | 数 |\n|---|---|\n| 张　三 | 1 |')
})

test('lines nobody touched keep their form, whatever is edited beside them', () => {
  for (const [source, at, edited] of [
    // An item and its second line can be indented differently, and neither the way the editor does it.
    ['*   **登录**: 已完成  \n    代码在 src/auth_v2\n*   **报表_new**: 未开始\n', '_v2', '*   **登录**: 已完成  \n    代码在 src/auth_v2X\n*   **报表_new**: 未开始\n'],
    ['- 登录\n  代码在 src/auth_v2\n    - 接口 user_id\n    - 页面\n- 支付\n', 'user_id', '- 登录\n  代码在 src/auth_v2\n    - 接口 user_idX\n    - 页面\n- 支付\n'],
    ['*   修复 user_id 校验\n    见 `x_y`\n    * a_b\n', 'a_b', '*   修复 user_id 校验\n    见 `x_y`\n    * a_bX\n'],
  ] as const) {
    const note = new NoteMarkdown(source)
    const saved = note.save(new Transform(note.doc).insert(find(note.doc, at) + at.length, note.doc.type.schema.text('X')).doc)
    assert.equal(saved, edited)
  }
  // Addresses in a table, of which only the last row changes.
  const rows = '| 张三 | zs@example.com |\n|---|---|\n| 李四 | www.example.com |\n| 王五 | <ww@example.com> |\n'
  const table = reopen(`${rows}| 尾 | |\n`, doc => new Transform(doc).insert(find(doc, '尾') + 1, doc.type.schema.text('X')).doc)
  assert.ok(table.saved.startsWith(`${rows}| 尾X `), table.saved)
  // Shift+Enter behind a line, and a remark below it.
  const { saved } = reopen('* 修复 user_id 校验\n* 更新 api_key 文档\n', (doc) => {
    const { schema } = doc.type
    return new Transform(doc).insert(find(doc, ' 校验') + 3, [schema.node('hardBreak'), schema.text('备注')]).doc
  })
  assert.equal(saved, '* 修复 user_id 校验  \n  备注\n* 更新 api_key 文档\n')
})

test('typing behind a link to code keeps the address', () => {
  assert.equal(new NoteMarkdown('').save(paragraphOf(['见 '], ['src/a.ts', 'link', 'code'], ['，已改', 'code'])), '见 [`src/a.ts`](https://a.b)，已改\n')
})

test('a checklist opens as one, whatever is above it', () => {
  for (const above of ['1. a\n2. b \n\n', '- a\n  - b\n\n  \n', '- a\n- b\n\n']) {
    const tasks = '- [ ] 买\n- [ ] 丙  \n  丁\n\n尾\n'
    const { saved, doc } = reopen(above + tasks, doc => new Transform(doc).insert(find(doc, '买') + 1, doc.type.schema.text('菜')).doc)
    assert.equal(saved, above + tasks.replace('买', '买菜'))
    assert.deepEqual(doc.children.map(node => node.type.name).slice(1), ['taskList', 'paragraph'], above)
  }
  // Tiptap does not read a task that starts with a wide space.
  const { schema } = new NoteMarkdown('').doc.type
  const task = (...lines: string[]): Node => schema.node('taskItem', null, lines.map(line => schema.node('paragraph', null, [schema.text(line)])))
  assert.equal(new NoteMarkdown('').save(schema.node('doc', null, [schema.node('taskList', null, [task('　　买菜', '　二段')])])), '- [ ] 买菜\n\n  　二段\n')
})

test('an empty first item and a line of dashes stay what they are', () => {
  const { schema } = new NoteMarkdown('').doc.type
  const item = (...content: Node[]): Node => schema.node('listItem', null, content)
  const text = (text: string): Node => schema.node('paragraph', null, text === '' ? [] : [schema.text(text)])
  for (const list of [
    schema.node('orderedList', null, [item(text('')), item(text('甲')), item(text('乙'))]), schema.node('bulletList', null, [item(text('')), item(text('甲'))]),
    schema.node('bulletList', null, [item(text('甲'), schema.node('bulletList', null, [item(text('')), item(text('乙'))]))]), schema.node('bulletList', null, [item(text('甲')), item(text(''))]),
  ]) {
    const saved = new NoteMarkdown('').save(schema.node('doc', null, [list]))
    const again = new NoteMarkdown(saved).doc
    assert.equal(again.firstChild!.type, new NoteMarkdown('').doc.type.schema.nodes[list.type.name], saved)
    assert.equal(again.firstChild!.childCount, list.childCount, saved)
  }
  const line = schema.node('hardBreak')
  const note = new NoteMarkdown(new NoteMarkdown('').save(schema.node('doc', null, [schema.node('paragraph', null, [schema.text('谢谢'), line, schema.text('--'), line, schema.text('小王')])])))
  assert.deepEqual(note.doc.children.map(node => [node.type.name, node.textContent]), [['paragraph', '谢谢--小王']])
})

test('a line with nothing but a wide space is no empty line', () => {
  assert.deepEqual(kinds('首\n\n　  \n尾\n'), ['paragraph', 'paragraph'])
})

test('a list that ends in a space opens as one', () => {
  for (const source of ['- a \n', '1. a  \n\nb\n']) assert.match(kinds(source)[0]!, /List$/, source)
})

test('text in a checklist that looks like HTML stays text', () => {
  const { saved, doc } = reopen('- [ ] a\n- [ ] b\n', doc => insertText(doc, 0, ' Array<string>'))
  assert.equal(doc.firstChild!.type.name, 'taskList', saved)
  assert.equal(doc.textContent, 'ab Array<string>')
})

test('steps are saved with the numbers on screen', () => {
  assert.equal(reopen('1. build\n2. test\n3. deploy\n', doc => split(doc, 'test', 2)).saved, '1. build\n2. \n3. test\n4. deploy\n')
  assert.equal(reopen('1. build\n2. test\n3. deploy\n', doc => new Transform(doc).delete(find(doc, 'test') - 2, find(doc, 'test') + 6).doc).saved, '1. build\n2. deploy\n')
  assert.equal(reopen('1. a\n1. b\n1. c\n', doc => split(doc, 'c', 2)).saved, '1. a\n1. b\n1. \n1. c\n')
})

test('a list keeps the blank lines between its items', () => {
  assert.equal(typeInto('- a\n\n- b\n\n  c\n\n- d\n', 0, 'X'), '- a\n\n- b\n\n  c\n\n- dX\n')
  assert.equal(reopen('1. a\n\n2. b\n\n3. c\n', doc => split(doc, 'b', 2)).saved, '1. a\n\n2. \n\n3. b\n\n4. c\n')
  assert.equal(reopen('- a\n\n- b\n', doc => split(insertText(doc, 0, 'XY'), 'Y', 2)).saved, '- a\n\n- bX\n\n- Y\n')
  assert.equal(reopen('- a\n- b\n', doc => split(insertText(doc, 0, 'XY'), 'Y', 2)).saved, '- a\n- bX\n- Y\n')
})

test('an empty nested item does not turn its list into source', () => {
  const { doc } = reopen('- a\n  - b\n- c\n', doc => new Transform(doc).split(find(doc, 'b') + 1, 2).doc)
  assert.deepEqual(doc.children.map(node => node.type.name), ['bulletList'])
  assert.equal(doc.textContent, 'abc')
})

/** Random notes, one random edit each: every block that was not edited keeps its bytes. */
test('an edit never touches another block', () => {
  const pool = [
    '# t #', 'S\n===', 'p *a* __b__ 1 * 2 a_b_c', 'soft\nbreak  \nhard\\\nend', '- a\n- b\n  - c\n    - d', '* a\n\n* b\n\n  c', '+ a\n+ b', '1. a\n2. b\n   - c',
    '1. a\n1. b', '7) a\n8) b', '- [ ] x\n- [X] y', '|a|b|\n|---|:-:|\n|1\\|2|`x\\|y`|', '| 名   | b |\n| ---- | - |\n| 1    | 2 |', '```js title="a"\nx\n\ny\n```', '~~~\nx\n~~~',
    '> [!NOTE]\n> a\n> - b', '> a\nlazy', '***', '<details>\n<summary>s</summary>', '</details>', '<div>\n<b>x</b>\n</div>', '<!-- c -->', 'see[^1]', '[^1]: note', '![i](a.png "t")',
    'https://a.b/c_d and <https://x.y>', 'a<br>b', '- a\n    - b\n    - c', '1. a\n\n   ```sh\n   x\n   ```\n2. b', '&copy; &amp; \\* \\_', '$$\nx^2\n$$', '- a\n\n  > q\n\n- b',
    '~~d~~ `` a`b ``', '*   wide\n*   gap', '{{ x }} [[wiki]] #tag', '[ref]: https://e.x "t"', 'see [t][ref] and [ref]',
  ]
  const random = randomFrom(7)
  const pick = (n: number): number => Math.floor(random() * n)
  let checked = 0
  for (let round = 0; round < Number(process.env.FUZZ_ROUNDS ?? 400); round += 1) {
    const newline = random() < 0.15 ? '\r\n' : '\n'
    const parts = Array.from({ length: 2 + pick(7) }, () => pool[pick(pool.length)]!.replaceAll('\n', newline))
    const gaps = parts.map(() => newline.repeat(random() < 0.15 ? 3 : 2))
    const tail = random() < 0.25 ? '' : newline
    const source = parts.map((part, at) => part + (at === parts.length - 1 ? tail : gaps[at]!)).join('')
    const note = new NoteMarkdown(source)
    assert.equal(note.save(note.doc), source)
    // Neighbours that Markdown itself reads as one block are not a case this can check.
    const isList = (part: string | undefined): boolean => /^(?:[-*+]|\d+[.)])\s/.test(part ?? '')
    if (note.doc.childCount !== parts.length || parts.some((part, index) => isList(part) && isList(parts[index + 1]))) continue
    const at = pick(parts.length)
    const { doc } = note
    const nodes = [...doc.children]
    const operation = pick(3)
    const expected = [...parts]
    if (operation === 0) {
      if (doc.child(at).type.name === 'horizontalRule') continue
      nodes.splice(0, nodes.length, ...insertText(doc, at, '§').children)
      expected.splice(at, 1)
    } else if (operation === 1) {
      nodes.splice(at, 1)
      expected.splice(at, 1)
    } else {
      nodes.splice(at, 0, doc.type.schema.node('paragraph', null, [doc.type.schema.text('§')]))
    }
    const saved = note.save(doc.type.schema.node('doc', null, nodes))
    let from = 0
    for (const part of expected) {
      const found = saved.indexOf(part, from)
      assert.ok(found >= 0, `lost ${JSON.stringify(part)}\nfrom ${JSON.stringify(source)}\nto   ${JSON.stringify(saved)}`)
      from = found + part.length
    }
    assert.ok(saved.endsWith(tail))
    if (operation !== 1) assert.equal(saved.split('§').length, 2)
    checked += 1
  }
  assert.ok(checked > 200, `only ${checked} notes checked`)
})

test('a change from outside replaces the blocks that differ and no others', () => {
  const change = (doc: Node, text: string): { replaced: string; blocks: string[]; saved: string } | undefined => {
    const note = new NoteMarkdown(text, doc.type.schema)
    const found = changeBetween(doc, note.doc.children)
    if (found === undefined) return undefined
    const { from, to, nodes } = found
    return { replaced: doc.textBetween(from, to, '|'), blocks: nodes.map(node => node.textContent), saved: note.save(new Transform(doc).replaceWith(from, to, nodes).doc) }
  }
  const { doc } = new NoteMarkdown('# a\n\nb\n\nc\n')
  const paragraph = doc.type.schema.nodes.paragraph!.create()
  // The user just pressed Enter, once in the middle and once at the end.
  const typing = new Transform(doc).insert(doc.content.size, paragraph).insert(3, paragraph).doc
  assert.equal(change(doc, '# a\n\nb\n\nc\n'), undefined)
  assert.equal(change(typing, '# a\n\nb\n\nc\n'), undefined)
  assert.deepEqual(change(typing, '# a\n\nb\n\nC\n'), { replaced: 'c', blocks: ['C'], saved: '# a\n\nb\n\nC\n' })
  assert.deepEqual(change(typing, '# a\n\nb\n\nc\n\nd\n'), { replaced: '', blocks: ['d'], saved: '# a\n\nb\n\nc\n\nd\n' })
  assert.deepEqual(change(typing, '# a\n\nc\n'), { replaced: 'b', blocks: [], saved: '# a\n\nc\n' })
  assert.deepEqual(change(doc, 'new\n\n# a\n\nb\n\nc\n'), { replaced: '', blocks: ['new'], saved: 'new\n\n# a\n\nb\n\nc\n' })
  // Of one text only a part, as the caret may be in the rest of it.
  const code = new NoteMarkdown('```js\naa\nb\n```\n').doc
  assert.deepEqual(change(code, '```js\naaa // c\nb\n```\n'), { replaced: '', blocks: ['a // c'], saved: '```js\naaa // c\nb\n```\n' })
  assert.deepEqual(change(code, '```js\na\nb\n```\n'), { replaced: 'a', blocks: [], saved: '```js\na\nb\n```\n' })
  assert.deepEqual(change(code, '```ts\naa\nb\n```\n'), { replaced: 'aa\nb', blocks: ['aa\nb'], saved: '```ts\naa\nb\n```\n' })
})

test('the link around a picture is kept when the text beside it is edited', () => {
  const cases = [
    '[![CI](https://a.b/ci.svg)](https://a.b/runs) text\n', '[![t](.assets/t.png "T")](.assets/big.png "B") text\n', '- [![b](https://a.b/b.svg)](https://a.b)\n- text\n',
    '| a | b |\n| --- | ---- |\n| [![b](b.svg)](https://a.b) | text |\n', '[![a](a.svg)](https://a.b) [![b](b.svg)](https://c.d) text\n', '![plain](a.png) text\n',
  ]
  for (const source of cases) {
    const { saved } = reopen(source, doc => new Transform(doc).insert(find(doc, 'text') + 4, doc.type.schema.text('X')).doc)
    assert.equal(saved.replace(/ +\|/g, ' |'), source.replace('text', 'textX').replace(/ +\|/g, ' |'))
  }
})

test('the address of a picture may hold spaces and brackets', () => {
  for (const src of ['https://a.b/x y.png', 'https://a.b/x(1.png', '.assets/a (1).png']) {
    const { saved } = reopen('text\n', doc => new Transform(doc).insert(5, doc.type.schema.nodes.image!.create({ src, alt: 'a' })).doc)
    assert.equal(new NoteMarkdown(saved).doc.firstChild!.lastChild!.attrs.src, src, saved)
  }
})
