/** Pictures put into the text by the editor. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Editor } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'
import { AllSelection, type Selection } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import { MarkdownDoc } from '../src/client/editor/markdown.ts'
import { describe, dropPlace, placePictures, waitingPictures } from '../src/client/editor/pictures.ts'
import { editorExtensions } from '../src/client/editor/schema.ts'
import { withPlugins } from './editor.ts'

/** A document open in an editor. `‸` is where the caret is, and a second one ends the selection. */
function open(source: string) {
  const markdown = new MarkdownDoc(source.replaceAll('‸', ''))
  const editor = new Editor({ element: null, extensions: [...editorExtensions, waitingPictures('')], content: new MarkdownDoc(source).doc.toJSON() })
  withPlugins(editor)
  const marks: number[] = []
  editor.state.doc.descendants((node, pos) => { for (const { index } of node.text?.matchAll(/‸/g) ?? []) marks.push(pos + index) })
  for (const mark of marks.toReversed()) editor.view.dispatch(editor.state.tr.delete(mark, mark + 1))
  if (marks.length > 0) editor.commands.setTextSelection({ from: marks[0]!, to: marks.at(-1)! - (marks.length - 1) })
  // It has no page to be shown on, and is open all the same.
  let closed = false
  Object.defineProperty(editor, 'isDestroyed', { get: () => closed })
  /** Files by name, each kept when it is told so. */
  const uploads = new Map<string, { keep: () => void; refuse: () => void }>()
  const left: string[] = []
  const save = (doc: Node): string => new MarkdownDoc(markdown.save(editor.state.doc), doc.type.schema).save(doc)
  return {
    editor, uploads,
    type: (text: string) => { editor.view.dispatch(editor.state.tr.insertText(text)) },
    place: (names: string[], at: number | 'selection' = editor.state.selection.to) => placePictures(editor, names.map(name => new File([], `${name}.png`)), at, {
      urlOf: () => undefined,
      follow: () => () => {},
      add: ({ name }) => new Promise((resolve, reject) => { uploads.set(name.replace('.png', ''), { keep: () => { resolve(`.assets/${name}`) }, refuse: () => { reject(new Error(name)) } }) }),
    }, (doc) => { left.push(save(doc)) }),
    close: () => { closed = true },
    text: () => save(editor.state.doc),
    left,
  }
}

/** What a document says once pictures are in it and the user has typed "X". */
async function insert(source: string, names = ['1'], at?: number | 'selection'): Promise<string> {
  const note = open(source)
  const placed = note.place(names, at)
  for (const { keep } of note.uploads.values()) keep()
  assert.deepEqual(await placed, [])
  note.type('X')
  return note.text()
}

test('pictures go where the caret is, and below headings and code', async () => {
  assert.equal(await insert('# T\n\nabc‸def\n'), '# T\n\nabc![1](.assets/1.png)Xdef\n')
  assert.equal(await insert('- one‸\n- two\n', ['1', '2']), '- one![1](.assets/1.png)![2](.assets/2.png)X\n- two\n')
  assert.equal(await insert('# Title‸\n\nabc\n'), '# Title\n\n![1](.assets/1.png)X\n\nabc\n')
  assert.equal(await insert('```\ncode‸\n```\n'), '```\ncode\n```\n\n![1](.assets/1.png)X\n')
  assert.equal(await insert('| a | b |\n| - | - |\n| cell‸ | 2 |\n'), '| a | b |\n| - | - |\n| cell![1](.assets/1.png)X | 2   |\n')
  assert.equal(await insert('a ‸word‸ b\n', ['1'], 'selection'), 'a ![1](.assets/1.png)X b\n')
})

test('pictures can take the place of everything or of some cells, and the caret stays in a text', async () => {
  const selections: [string, (doc: Node) => Selection][] = [
    ['# T\n\nabc\n', doc => new AllSelection(doc)],
    ['| a | b |\n| - | - |\n| c | d |\n', (doc) => {
      const cells: number[] = []
      doc.descendants((node, pos) => { if (/^table(?:Cell|Header)$/.test(node.type.name)) cells.push(pos) })
      return CellSelection.create(doc, cells[0]!, cells[3]!)
    }],
  ]
  for (const [source, selection] of selections) {
    const note = open(source)
    note.editor.view.dispatch(note.editor.state.tr.setSelection(selection(note.editor.state.doc)))
    const placed = note.place(['1'], 'selection')
    note.uploads.get('1')!.keep()
    await placed
    const { $from } = note.editor.state.selection
    assert.deepEqual([$from.parent.type.name, $from.nodeBefore?.type.name], ['paragraph', 'image'], source)
  }
})

test('what is typed while a picture is stored comes after it, and a second picture after the first', async () => {
  const note = open('abc‸\n')
  const [first, second] = [note.place(['1']), note.place(['2'])]
  note.type(' caption')
  const third = note.place(['3'])
  for (const name of ['3', '2', '1']) note.uploads.get(name)!.keep()
  await Promise.all([first, second, third])
  assert.equal(note.text(), 'abc![1](.assets/1.png)![2](.assets/2.png) caption![3](.assets/3.png)\n')
})

test('a refused picture takes nothing with it', async () => {
  const note = open('a ‸word‸ b\n')
  const placed = note.place(['1'], 'selection')
  note.uploads.get('1')!.refuse()
  assert.deepEqual((await placed).map(cause => (cause as Error).message), ['1.png'])
  assert.equal(note.text(), 'a word b\n')
})

test('a document that is closed while a picture is stored still gets it', async () => {
  const note = open('abc‸\n\ndef\n')
  const placed = note.place(['1'])
  note.close()
  note.uploads.get('1')!.keep()
  await placed
  assert.deepEqual(note.left, ['abc![1](.assets/1.png)\n\ndef\n'])
})

test('a picture dropped beside the text of a table cell goes into that cell', () => {
  const { doc } = new MarkdownDoc('| a | b |\n| - | - |\n| c | d |\n\nend\n')
  let cells = 0
  doc.descendants((node, pos) => {
    if (!/^table(?:Cell|Header)$/.test(node.type.name)) return
    cells += 1
    for (const at of [pos + 1, pos + node.nodeSize - 1]) {
      const $at = doc.resolve(dropPlace(doc, at))
      assert.deepEqual([$at.parent.type.name, $at.node(-1)], ['paragraph', node])
    }
  })
  assert.equal(cells, 4)
  assert.equal(dropPlace(doc, doc.content.size), doc.content.size)
})

test('a picture is described by its file name, as far as Markdown can write it', () => {
  const names: [string, string][] = [['架构图 v2.png', '架构图 v2'], ['IMG_1234.JPG', 'IMG_1234'], ['image.png', ''], ['a[1]](x).png', 'a 1 (x)'], ['.png', ''], ['no extension', 'no extension'], ['a\\`*<b>&.gif', 'a b'], ['The <dialog> element.png', 'The dialog element']]
  for (const [name, words] of names) {
    assert.equal(describe(name), words)
    const { doc } = new MarkdownDoc('x\n')
    const after = new MarkdownDoc('x\n').save(doc.type.create(null, [doc.type.schema.nodes.paragraph!.create(null, doc.type.schema.nodes.image!.create({ src: '.assets/1.png', alt: words }))]))
    assert.equal(after, `![${words}](.assets/1.png)\n`)
    assert.equal(new MarkdownDoc(after).doc.firstChild?.firstChild?.attrs.alt, words)
  }
})
