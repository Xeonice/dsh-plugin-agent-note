import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Editor } from '@tiptap/core'
import type { Mark, Node } from '@tiptap/pm/model'
import { Transform } from '@tiptap/pm/transform'
import { INK, PAPER, SHADES, colorsOf, shadeOf } from '../src/client/editor/colors.ts'
import { NoteMarkdown } from '../src/client/editor/markdown.ts'
import { noteExtensions } from '../src/client/editor/schema.ts'
import { randomFrom } from './editor.ts'

const { schema } = new NoteMarkdown('').doc.type
const ink = (color: string): Mark => schema.mark('textColor', { color })
const paper = (color: string): Mark => schema.mark('highlight', { color })
const [red, yellow, bold] = [ink('red'), paper('yellow'), schema.mark('bold')]
const line = (...marks: Mark[]): Node => schema.node('hardBreak', null, undefined, marks)
const text = (text: string, ...marks: Mark[]): Node => schema.text(text, marks)
const paragraph = (...content: Node[]): Node => schema.node('paragraph', null, content)
const insert = (doc: Node, at: number, text: string): Node => new Transform(doc).insert(at, schema.text(text)).doc
const save = (...blocks: Node[]): string => new NoteMarkdown('').save(schema.node('doc', null, blocks))

/** Each stretch of coloured text in a note, with its colours. */
function colorsIn(doc: Node): [text: string, ...colors: string[]][] {
  const found: [string, ...string[]][] = []
  doc.descendants((node) => {
    const colors = node.marks.filter(mark => ['textColor', 'highlight'].includes(mark.type.name)).map(mark => mark.attrs.color as string)
    if (node.isText && colors.length > 0) found.push([node.text!, ...colors])
  })
  return found
}
const reopened = (source: string): [string, ...string[]][] => colorsIn(new NoteMarkdown(source).doc)

test('every colour has a shade, and those of the menus have their own', () => {
  for (const shade of SHADES) assert.deepEqual([shadeOf(INK[shade]), shadeOf(PAPER[shade])], [shade, shade])
  for (const [color, shade] of Object.entries({
    '#d73a49': 'red', '#e36209': 'orange', '#fff3cd': 'yellow', '#28a745': 'green', '#0366d6': 'blue', '#6f42c1': 'purple', '#ccc': 'gray', '#ff000080': 'red',
    'rgb(255, 0, 0)': 'red', 'hsl(120 50% 40%)': 'green', 'crimson': 'red', 'black': 'plain', '#24292f': 'plain', '#fff': 'plain',
    'url(x)': undefined, 'transparent': undefined, 'rgb(1,2)': undefined, '#12': undefined, 'constructor': undefined,
  })) assert.equal(shadeOf(color), shade, color)
})

test('only tags that say a colour and nothing else are read as one', () => {
  for (const [tag, colors] of [
    ['<span style="color:red">', { ink: 'red' }], ['<span style="background-color: #fff3cd; color:#856404">', { ink: '#856404', paper: '#fff3cd' }],
    ['<font color=\'red\'>', { ink: 'red' }], ['<mark>', { paper: 'yellow' }], ['<mark style="background: #ffeeba">', { paper: '#ffeeba' }],
    ['<span class="x">', undefined], ['<span style="color:red;font-size:20px">', undefined], ['<span style="color:url(x)">', undefined], ['<b>', undefined], ['<SPAN STYLE="COLOR: Crimson">', { ink: 'crimson' }],
  ] as const) assert.deepEqual(colorsOf(tag), colors, tag)
})

test('colours others wrote are shown, and stay as they are written', () => {
  for (const [source, colors] of [
    ['数据库 <span style="color:#d73a49">失败</span>，接口 <font color="green">通过</font>', [['失败', '#d73a49'], ['通过', 'green']]],
    ['**粗<span style="color: red;">红</span>体**和<mark>高亮</mark>', [['红', 'red'], ['高亮', 'yellow']]],
    ['<span style="color:red">外<span style="color:blue">内</span>外</span>', [['外', 'red'], ['内', 'blue'], ['外', 'red']]],
    ['<mark>甲</mark> <mark>乙</mark>', [['甲', 'yellow'], ['乙', 'yellow']]],
    ['x <mark>a \\</mark> b</mark>', [['a </mark> b', 'yellow']]],
    ['- <mark>增长 30%[^1]</mark>\n- <mark>![图](https://a.b/c.png) 说明</mark>', [['增长 30%', 'yellow'], [' 说明', 'yellow']]],
    ['- <mark>a</mark>\n- b', [['a', 'yellow']]], ['- [ ] <mark>a</mark>\n- [x] b', [['a', 'yellow']]], ['# <span style="color:red">标题</span>', [['标题', 'red']]],
    ['| <mark>a</mark> | b |\n| - | - |\n| <span style="color:red">x<br>y</span> | 2 |', [['a', 'yellow'], ['x', 'red'], ['y', 'red']]],
    ['<span style="color:red">a `</span>` b</span>', [['a ', 'red'], ['</span>', 'red'], [' b', 'red']]],
  ] as [string, [string, ...string[]][]][]) {
    const note = new NoteMarkdown(`${source}\n\n尾\n`)
    assert.deepEqual(colorsIn(note.doc), colors, source)
    assert.equal(note.save(note.doc), `${source}\n\n尾\n`)
    assert.equal(note.save(insert(note.doc, note.doc.content.size - 1, 'X')), `${source}\n\n尾X\n`)
  }
  // Nor does an edit in the same block reword its other lines.
  for (const line of [
    '**<span style="color:red">严重</span>**：失败', '<span style="color:red">[文档](https://a.b)</span> 过期', '<span style="color:red"><mark>严重</mark></span> 过期', '~~<mark>旧</mark>~~ 的', '**<mark>前端</mark> <mark>后端</mark>**', '<mark>前端</mark> <mark>后端</mark> <span style="color:red"> 急 </span>。',
  ]) {
    const list = new NoteMarkdown(`- ${line}\n- 普通\n`)
    assert.equal(list.save(insert(list.doc, list.doc.content.size - 3, 'X')), `- ${line}\n- 普通X\n`)
    const table = new NoteMarkdown(`| 名 | 值 |\n|---|---|\n| ${line} | 1 |\n| 普通 | 2 |\n`)
    assert.equal(table.save(insert(table.doc, table.doc.content.size - 4, 'X')).split('\n')[2], `| ${line} | 1 |`)
  }
  for (const end of ['  \n', '\n']) {
    for (const lines of [`<mark>一</mark>${end}<mark>二</mark>${end}`, `<mark>一${end}二</mark>${end}`]) {
      const note = new NoteMarkdown(`${lines}三\n`)
      assert.equal(note.save(insert(note.doc, note.doc.content.size - 1, 'X')), `${lines}三X\n`)
    }
  }
  const list = new NoteMarkdown('- 数据库 <font color="#d73a49">失败</font>\n- <mark style="background: #ffeeba">先发哪一版</mark>\n')
  assert.equal(list.save(insert(list.doc, 3, '主')), '- 主数据库 <span style="color:#d73a49">失败</span>\n- <mark style="background: #ffeeba">先发哪一版</mark>\n')
})

test('HTML that says more than a colour is shown as source', () => {
  for (const source of [
    '<span style="color:red">未闭合', '多余</span>', '<span class="x">a</span>', '<span style="color:red;font-size:20px">a</span>', '<span style="color:url(x)">a</span>',
    '**a <span style="color:red">b** c</span>', '<span style="color:red">\n整段\n</span>', '<span style="color:red">第一段\n\n第二段</span>', '<mark onclick="x()">a</mark>',
  ]) assert.equal(new NoteMarkdown(source).doc.children.every(node => node.type.name === 'markdownSource'), true, source)
  assert.deepEqual(reopened('`<span style="color:red">a</span>`'), [])
})

test('colours are written as short as they can be', () => {
  for (const [content, expected] of [
    [[text('先发布'), text('再观察', red)], '先发布<span style="color:red">再观察</span>'],
    [[text('甲', yellow), text('乙', paper('lightgreen'))], '<mark>甲</mark><mark style="background-color:lightgreen">乙</mark>'],
    [[text('两种', yellow, red)], '<mark><span style="color:red">两种</span></mark>'],
    [[text('粗', bold), text('红', red, bold), text('体', bold)], '**粗<span style="color:red">红</span>体**'],
    [[text('段', yellow), text('重点', yellow, bold), text('在这', bold), text('结束')], '<mark>段**重点**</mark>**在这**结束'],
    [[text('红', red), line(red), text('字', red)], '<span style="color:red">红  \n字</span>'],
    [[text('红', red), line(), text('字', red)], '<span style="color:red">红</span>  \n<span style="color:red">字</span>'],
    // No tag reaches across an empty line.
    [[text('红', red), line(red), line(red), text('字', red)], '<span style="color:red">红</span>  \n\n<span style="color:red">字</span>'],
    [[text('a'), text(' ', yellow), text('b')], 'a b'],
    // Enter before a line break leaves it at the start.
    [[line(), text('红', red), text('字', bold)], '<span style="color:red">红</span>**字**'],
    [[schema.node('footnoteReference', { label: '1' }, undefined, [yellow])], '<mark>[^1]</mark>'],
    [[text('见', yellow), schema.node('image', { src: 'https://a.b/c.png', alt: '图' }, undefined, [yellow])], '<mark>见![图](https://a.b/c.png)</mark>'],
    [[text('</span>', red)], '<span style="color:red">&lt;/span&gt;</span>'],
  ] as [Node[], string][]) assert.equal(save(paragraph(...content)), `${expected}\n`)
  assert.equal(save(schema.node('heading', { level: 2 }, [text('一', yellow), line(yellow), text('二', yellow)])), '## <mark>一<br>二</mark>\n')
  const cell = (...content: Node[]): Node => schema.node('tableHeader', null, [paragraph(...content)])
  assert.equal(save(schema.node('table', null, [schema.node('tableRow', null, [cell(line(), text('红', red))])])).split('\n')[0], '| <br><span style="color:red">红</span> |')
  const item = (...content: Node[]): Node => schema.node('listItem', null, [paragraph(...content)])
  const list = save(schema.node('bulletList', null, [item(text('一'), line(), text('二', yellow)), item(line(), text('三', red))]))
  assert.equal(list, '- 一  \n  <mark>二</mark>\n- <span style="color:red">三</span>\n')
  assert.deepEqual(new NoteMarkdown(list).doc.children.map(node => [node.type.name, node.childCount]), [['bulletList', 2]])
})

test('no combination of marks loses a colour or the text', () => {
  const words = ['重点', '。', 'word', ' ', '　', '，“', '10%', 'a_b', '!', ' x', 'y ', '<b>', '*', '</span>']
  const random = randomFrom(5)
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!
  const letters = (doc: Node): string[] => {
    const out: string[] = []
    doc.descendants((node) => { for (const letter of node.text ?? (node.type.name === 'footnoteReference' ? '^' : '')) if (letter.trim() !== '') out.push(letter + node.marks.map(mark => mark.attrs.color as string ?? '').filter(Boolean).join()) })
    return out
  }
  for (let round = 0; round < Number(process.env.FUZZ_ROUNDS ?? 600); round += 1) {
    const parts = Array.from({ length: 1 + Math.floor(random() * 6) }, () => {
      const marks = [
        ...random() < 0.3 ? [paper(pick(['yellow', 'lightgreen']))] : [], ...random() < 0.4 ? [ink(pick(['red', '#0366d6']))] : [],
        ...['bold', 'italic', 'strike', 'code'].filter(() => random() < 0.2).map(mark => schema.mark(mark)), ...random() < 0.15 ? [schema.mark('link', { href: 'https://a.b' })] : [],
      ]
      return random() < 0.1 ? line(...marks) : random() < 0.05 ? schema.node('footnoteReference', { label: '1' }, undefined, marks) : text(pick(words), ...marks)
    })
    const block = paragraph(...parts, text('尾'))
    const saved = save(random() < 0.5 ? block : schema.node('bulletList', null, [schema.node('listItem', null, [block])]))
    assert.equal(letters(new NoteMarkdown(saved).doc).join(' '), letters(block).join(' '), saved)
  }
})

test('picking a colour colours what is selected, or what is typed next', () => {
  const editor = new Editor({ element: null, extensions: noteExtensions, content: new NoteMarkdown('先发布\n').doc.toJSON() })
  editor.chain().setTextSelection({ from: 1, to: 2 }).setMark('textColor', { color: INK.red }).run()
  editor.chain().setTextSelection({ from: 1, to: 3 }).setMark('highlight', { color: PAPER.yellow }).run()
  // Another colour takes the place of the first one, and the two kinds do not touch each other.
  editor.commands.setMark('textColor', { color: INK.blue })
  editor.chain().setTextSelection(4).setMark('textColor', { color: INK.red }).run()
  editor.view.dispatch(editor.state.tr.insertText('急'))
  editor.commands.unsetMark('textColor')
  editor.view.dispatch(editor.state.tr.insertText('事'))
  assert.equal(new NoteMarkdown('').save(new NoteMarkdown('').doc.type.schema.nodeFromJSON(editor.getJSON())), '<mark><span style="color:blue">先发</span></mark>布<span style="color:red">急</span>事\n')
  editor.commands.setContent({ type: 'doc', content: [{ type: 'codeBlock', content: [{ type: 'text', text: 'code' }] }] })
  assert.equal(editor.can().setMark('textColor'), false)
  editor.destroy()
})
