/** Code blocks as they are typed and pasted: what opens one, and what the keys in it do. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Editor } from '@tiptap/core'
import { undo } from '@tiptap/pm/history'
import { TextSelection, type Command } from '@tiptap/pm/state'
import { closeCode, emptyToText, indent, infoOf, nextLine, openFence, pasteBlock, pasteCode, selectCode } from '../src/client/editor/code.ts'
import { NoteMarkdown } from '../src/client/editor/markdown.ts'
import { noteExtensions } from '../src/client/editor/schema.ts'
import { withPlugins } from './editor.ts'

/** A note with the caret at the `‸` in it, or a selection between two. */
function editorAt(source: string): { editor: Editor; run: (command: Command) => boolean; type: (text: string) => void; markdown: () => string; shown: () => string } {
  const editor = new Editor({ element: null, extensions: noteExtensions, enablePasteRules: false, content: new NoteMarkdown(source).doc.toJSON() })
  const note = new NoteMarkdown(source.replaceAll('‸', ''), editor.schema)
  withPlugins(editor)
  const marks: number[] = []
  editor.state.doc.descendants((node, pos) => { for (const { index } of node.text?.matchAll(/‸/g) ?? []) marks.push(pos + index) })
  const { tr } = editor.state
  marks.toReversed().forEach(at => tr.delete(at, at + 1))
  editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, marks[0]!, (marks[1] ?? marks[0]! + 1) - 1)).setMeta('addToHistory', false))
  return {
    editor,
    run: command => command(editor.state, editor.view.dispatch),
    type: (text) => { editor.view.dispatch(editor.state.tr.insertText(text)) },
    markdown: () => note.save(editor.state.doc),
    shown: () => {
      const { doc, selection } = editor.state
      const tr = editor.state.tr.insertText('‸', selection.to)
      if (!selection.empty) tr.insertText('‸', selection.from)
      return doc.type.schema.nodes.doc!.create(null, tr.doc.children).toString()
    },
  }
}

/** What Enter behind this line makes of it, or undefined where it stays text. */
function opened(line: string): string | null | undefined {
  const { editor, run, type } = editorAt('甲‸\n')
  run((state, dispatch) => { dispatch?.(state.tr.split(state.selection.from)); return true })
  type(line)
  return run(openFence()) ? editor.state.selection.$from.parent.attrs.language as string | null : undefined
}

test('Enter behind an opening fence makes a code block, with all that the fence says', () => {
  const cases: [string, string | null | undefined][] = [
    ['```', null], ['```js', 'js'], ['```JavaScript', 'JavaScript'], ['```c++', 'c++'], ['```c#', 'c#'], ['```objective-c', 'objective-c'], ['```js title="a.js"', 'js title="a.js"'],
    ['``` js ', 'js'], ['   ```js', 'js'], ['````md', 'md'], ['~~~python', 'python'], ['```{r, echo=FALSE}', '{r, echo=FALSE}'], ['```中文', '中文'],
    // Four spaces are indented code, two signs are too few, and a backtick makes it code in a line.
    ['    ```js', undefined], ['``js', undefined], ['```js```', undefined], ['~~~a`b', undefined], ['a ```js', undefined],
    // As a Chinese keyboard writes them.
    ['···', null], ['···js', 'js'], ['··· c++', 'c++'], ['～～～js', 'js'], ['······', undefined], ['···然后就没有了', undefined], ['··· 然后', undefined],
  ]
  for (const [line, language] of cases) assert.equal(opened(line), language, line)
})

test('a space ends a fence only behind a language', () => {
  const atSpace = (line: string): string | null | undefined => {
    const { editor, run, type } = editorAt('甲‸\n')
    run((state, dispatch) => { dispatch?.(state.tr.split(state.selection.from)); return true })
    type(line)
    return run(openFence(word => ['js', 'c++'].includes(word))) ? editor.state.selection.$from.parent.attrs.language as string | null : undefined
  }
  assert.deepEqual(['```js', '~~~c++', '···js', '```', '```jso', '```js title="a.js"', 'js'].map(atSpace), ['js', 'c++', 'js', undefined, undefined, undefined, undefined])
})

/** Type a fence at the `‸`, press Enter and type "x". */
function typed(source: string, fence = '```js'): { text: string | undefined; undone: string } {
  const at = editorAt(source)
  at.type(fence)
  const before = at.editor.state.doc
  if (!at.run(openFence())) return { text: undefined, undone: '' }
  const middle = at.editor.state
  at.type('x')
  const text = at.markdown()
  // What is saved means what was on screen.
  assert.equal(new NoteMarkdown(text).save(new NoteMarkdown(text).doc), text)
  assert.equal(new NoteMarkdown('').save(new NoteMarkdown(text).doc), text, source)
  at.editor.view.updateState(middle)
  undo(at.editor.state, at.editor.view.dispatch)
  assert.ok(at.editor.state.doc.eq(before), at.editor.state.doc.toString())
  assert.equal(at.editor.state.selection.$from.parent.textBetween(0, at.editor.state.selection.$from.parentOffset, undefined, '\n').endsWith(fence), true)
  return { text, undone: at.shown() }
}

test('a fence works on any line, and one undo brings back what was typed', () => {
  const cases: [string, string | undefined][] = [
    ['‸const a\n\n乙\n', '```js\nxconst a\n```\n\n乙\n'],
    ['‸一\n二\n', '```js\nx一\n二\n```\n'],
    ['甲\n‸乙\n', '甲\n\n```js\nx乙\n```\n'],
    ['甲  \n‸乙\n', '甲\n\n```js\nx乙\n```\n'],
    ['- 甲\n  ‸乙\n- 丙\n', '- 甲\n  ```js\n  x乙\n  ```\n- 丙\n'],
    ['- ‸甲\n- 乙\n', '- ```js\n  x甲\n  ```\n- 乙\n'],
    ['1. 甲\n2. ‸乙\n', '1. 甲\n2. ```js\n   x乙\n   ```\n'],
    ['- [ ] 甲\n  ‸乙\n', '- [ ] 甲\n  ```js\n  x乙\n  ```\n'],
    ['> ‸甲\n', '> ```js\n> x甲\n> ```\n'],
    ['‸看 ![图](a.png)\n', undefined],
    ['‸看[^1]\n', undefined],
    ['| 甲 | 乙 |\n| --- | --- |\n| ‸ | 丙 |\n', undefined],
    ['```\n‸\n```\n', undefined],
  ]
  for (const [source, text] of cases) assert.equal(typed(source).text, text, source)
})

test('three backticks shown as code are no fence', () => {
  assert.equal(editorAt('`` ```js‸ ``\n').run(openFence()), false)
})

/** The code after a key, with the caret in it. */
function after(command: Command, code: string, language = 'js'): string | false {
  const at = editorAt(`\`\`\`\`${language}\n${code}\n\`\`\`\`\n`)
  if (!at.run(command)) return false
  return /codeBlock\("((?:[^"\\]|\\.)*)"\)/.exec(at.shown())?.[1]!.replaceAll('\\n', '\n').replaceAll('\\t', '\t') ?? at.shown()
}

test('Enter goes on at the indentation of the line, and leaves none on an empty one', () => {
  assert.equal(after(nextLine, 'if (a) {\n    b()‸\n}'), 'if (a) {\n    b()\n    ‸\n}')
  assert.equal(after(nextLine, 'a\n\tb‸c'), 'a\n\tb\n\t‸c')
  assert.equal(after(nextLine, '    b()\n    ‸'), '    b()\n\n    ‸')
  assert.equal(after(nextLine, 'a‸'), 'a\n‸')
  assert.equal(after(nextLine, '  a‸b\nc‸d'), '  a\n  ‸d')
})

test('Tab indents to the next stop, and all lines of a selection; Shift+Tab takes it back', () => {
  const [tab, back] = [indent(false), indent(true)]
  assert.equal(after(tab, '‸a'), '    ‸a')
  assert.equal(after(tab, 'ab‸'), 'ab  ‸')
  assert.equal(after(tab, '‸\na'), '    ‸\na')
  assert.equal(after(tab, 'a:\n  b: 1\n‸c'), 'a:\n  b: 1\n  ‸c')
  assert.equal(after(tab, 'a:\n\tb\n‸c'), 'a:\n\tb\n\t‸c')
  assert.equal(after(tab, 'a‸b\n\nc‸d\ne'), '    a‸b\n\n    c‸d\ne')
  assert.equal(after(tab, '‸a\nb\n‸c'), '    ‸a\n    b\n‸c')
  assert.equal(after(back, 'a\n    b‸'), 'a\nb‸')
  assert.equal(after(back, 'a\n  b‸'), 'a\nb‸')
  assert.equal(after(back, 'a\n\t\tb‸'), 'a\n\tb‸')
  assert.equal(after(back, '  ‸a\n    b‸\nc'), '‸a\n  b‸\nc')
  assert.equal(after(back, 'a‸'), 'a‸')
  // Back by as much as Tab went, in code that is all indented.
  assert.equal(after(back, '‸        a\n        b‸'), '‸    a\n    b‸')
  assert.equal(editorAt('甲‸\n').run(tab), false)
})

test('Enter leaves the block behind a closing fence or two empty lines', () => {
  const left = (code: string, rest = ''): string | false => {
    const at = editorAt(`\`\`\`\`\n${code}\n\`\`\`\`\n${rest}`)
    if (!at.run(closeCode)) return false
    at.type('乙')
    return at.markdown().replaceAll('````', '```')
  }
  const closed = '```\na\n```\n\n乙\n'
  for (const end of ['```', '~~~ ', '···', '', '    ']) assert.equal(left(`a\n${end.trim() === '' ? `${end}\n${end}` : end}‸`), closed, end)
  assert.equal(left('a\n\n‸', '\n丙\n'), '```\na\n```\n\n乙\n\n丙\n')
  for (const code of ['a\n‸', 'a\n```js‸', 'a\n```‸\nb']) assert.equal(left(code), false, code)
  // It closes the block inside, in Markdown shown as code.
  assert.equal(left('```js\na\n```‸'), false)
  assert.equal(left('```js\na\n```\n```‸'), '```\n```js\na\n```\n```\n\n乙\n')
})

test('Backspace turns an empty block into text where it is', () => {
  const emptied = (source: string): string => {
    const at = editorAt(source)
    const { $from } = at.editor.state.selection
    at.editor.view.dispatch(at.editor.state.tr.delete($from.start(), $from.end()))
    assert.equal(at.run(emptyToText), true)
    at.type('乙')
    return at.markdown()
  }
  assert.equal(emptied('甲\n\n```\n‸\n```\n\n丙\n'), '甲\n\n乙\n\n丙\n')
  assert.equal(emptied('- 甲\n- ```js\n  ‸\n  ```\n- 丙\n'), '- 甲\n- 乙\n- 丙\n')
  assert.equal(emptied('> 甲\n>\n> ```js\n> ‸\n> ```\n'), '> 甲\n>\n> 乙\n')
  assert.equal(editorAt('```\n‸a\n```\n').run(emptyToText), false)
})

test('Escape gives the next Tab to the page, but not once a click has gone back into the text', () => {
  const { editor } = editorAt('```\n‸a\n```\n')
  const { keydown, mousedown } = editor.state.plugins.map(plugin => plugin.props.handleDOMEvents).find(events => events?.blur)! as Record<string, (view: unknown, event: object) => boolean>
  const press = (key: string): boolean => keydown!(undefined, { key })
  assert.deepEqual([press('Tab'), press('Escape'), press('Shift'), press('Tab')], [false, false, false, true])
  assert.deepEqual([press('Escape'), mousedown?.(undefined, {}), press('Tab')], [false, false, false])
})

test('selecting everything starts with the code', () => {
  const at = editorAt('甲\n\n```\na‸b\n```\n')
  assert.equal(at.run(selectCode), true)
  assert.match(at.shown(), /codeBlock\("‸ab‸"\)/)
  assert.equal(at.run(selectCode), false)
})

test('code from VS Code gets its language, and a part of a line goes into the text', () => {
  const pasted = (source: string, code: string, mode = 'typescript'): string | false => {
    const at = editorAt(source)
    if (!at.run(pasteCode(code, mode))) return false
    at.type('X')
    return at.markdown()
  }
  assert.equal(pasted('甲‸乙\n', 'a\r\n  b\r\n', 'typescriptreact'), '甲\n\n```tsx\na\n  bX\n```\n\n乙\n')
  assert.equal(pasted('看 ‸ 吧\n', '__init__', 'python'), '看 __init__X 吧\n')
  assert.equal(pasted('- 甲‸\n- 乙\n', 'a\nb'), '- 甲\n  ```typescript\n  a\n  bX\n  ```\n- 乙\n')
  assert.equal(pasted('| 甲 | 乙 |\n| --- | --- |\n| 丙‸ | 丁 |\n', 'a\nb'), false)
  assert.equal(pasted('| 甲 | 乙 |\n| --- | --- |\n| 丙‸ | 丁 |\n', 'a'), '| 甲 | 乙 |\n| --- | --- |\n| 丙aX | 丁   |\n')
})

test('a block of code from elsewhere stays one in a list and behind text', () => {
  const pasted = (source: string, block: string): string | false => {
    const at = editorAt(source)
    return at.run(pasteBlock(new NoteMarkdown(block, at.editor.schema).doc.child(0))) && at.markdown()
  }
  const code = '~~~js title="a.js"\na\n  __b__\n~~~'
  assert.equal(pasted('- 甲\n- ‸\n', code), '- 甲\n- ~~~js title="a.js"\n  a\n    __b__\n  ~~~\n')
  assert.equal(pasted('甲‸\n', code), `甲\n\n${code}\n`)
  assert.equal(pasted('甲‸乙\n', '```sh\nnpm i\n```'), '甲npm i乙\n')
  assert.equal(pasted('| 甲 | 乙 |\n| --- | --- |\n| 丙‸ | 丁 |\n', code), false)
})

test('the language of code on the web', () => {
  const element = (className: string, inner?: object, parentElement: object | null = null): HTMLElement =>
    ({ className, parentElement, getAttribute: (name: string) => (inner as Record<string, string> | undefined)?.[name] ?? null, querySelector: () => (inner as { code?: object } | undefined)?.code ?? null }) as unknown as HTMLElement
  assert.equal(infoOf(element('', { code: { className: 'hljs language-js' } })), 'js')
  assert.equal(infoOf(element('prism-code language-c++', { code: { className: 'codeBlockLines' } })), 'c++')
  assert.equal(infoOf(element('', {}, { className: 'highlight highlight-source-shell notranslate' })), 'shell')
  assert.equal(infoOf(element('', {}, { className: 'highlight highlight-text-html-basic' })), 'html')
  assert.equal(infoOf(element('', {}, { className: 'highlight highlight-text-html-vue' })), 'vue')
  assert.equal(infoOf(element('brush: css notranslate')), 'css')
  assert.equal(infoOf(element('', { 'data-language': 'js title="a.js"' })), 'js title="a.js"')
  assert.equal(infoOf(element('shiki')), null)
})

test('a fence that is not one yet does not swallow the rest of the note', () => {
  const at = editorAt('甲‸\n\n乙\n')
  at.type('\n```js')
  const text = at.markdown()
  assert.equal(text, '甲\n\\`\\`\\`js\n\n乙\n')
  assert.ok(new NoteMarkdown(text, at.editor.schema).doc.eq(at.editor.state.doc))
})
