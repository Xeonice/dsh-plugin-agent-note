import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Fragment, type Node } from '@tiptap/pm/model'
import { Transform } from '@tiptap/pm/transform'
import { fencedAt, languageOf, withLanguage } from '../src/client/editor/fences.ts'
import { NoteMarkdown } from '../src/client/editor/markdown.ts'
import { summaryOf } from '../src/summary.ts'
import { randomFrom } from './editor.ts'

/** The first block of code in a note, wherever it is. */
function codeOf(doc: Node): { readonly node: Node; readonly at: number } {
  let found: { node: Node; at: number } | undefined
  doc.descendants((node, at) => { if (node.type.name === 'codeBlock') found ??= { node, at } })
  assert.ok(found !== undefined, `no code in ${JSON.stringify(doc.toJSON())}`)
  return found
}

const readCode = (source: string): readonly [string | null, string] => {
  const { node } = codeOf(new NoteMarkdown(source).doc)
  return [node.attrs.language as string | null, node.textContent]
}

/** What saves after the code, its language or both change. It has to read as that again, and to stay as it is. */
function edit(source: string, change: { readonly code?: string; readonly language?: string }): string {
  const note = new NoteMarkdown(source)
  const { node, at } = codeOf(note.doc)
  const info = (node.attrs.language as string | null) ?? ''
  const { code = node.textContent, language } = change
  const edited = new Transform(note.doc)
    .replaceWith(at + 1, at + 1 + node.content.size, code === '' ? Fragment.empty : note.doc.type.schema.text(code))
    .setNodeMarkup(at, undefined, { ...node.attrs, language: language === undefined ? info : withLanguage(info, language) }).doc
  const saved = note.save(edited)
  const again = new NoteMarkdown(saved)
  assert.equal(again.save(again.doc), saved)
  assert.deepEqual(readCode(saved), [(language === undefined ? info : withLanguage(info, language)) || null, code], saved)
  return saved
}

test('code is read as CommonMark has it', () => {
  for (const [source, language, code] of [
    ['```\n<\n >\n```', null, '<\n >'],
    ['```\naaa\n~~~\n```', null, 'aaa\n~~~'],
    ['````\naaa\n```\n``````', null, 'aaa\n```'],
    ['```', null, ''],
    ['`````\n\n```\naaa', null, '\n```\naaa'],
    ['> ```\n> aaa\n\nbbb', null, 'aaa'],
    ['```\n\n  \n```', null, '\n  '],
    ['```\n```', null, ''],
    [' ```\n aaa\naaa\n```', null, 'aaa\naaa'],
    ['  ```\naaa\n  aaa\naaa\n  ```', null, 'aaa\naaa\naaa'],
    ['   ~~~\n   aaa\n    aaa\n  aaa\n   ~~~', null, 'aaa\n aaa\naaa'],
    ['    ```\n    aaa\n    ```', null, '```\naaa\n```'],
    ['```\naaa\n  ```', null, 'aaa'],
    ['```\naaa\n    ```', null, 'aaa\n    ```'],
    ['~~~~~~\naaa\n~~~ ~~', null, 'aaa\n~~~ ~~'],
    ['~~~~    ruby startline=3 $%@#$\ndef\n~~~~~~~', 'ruby startline=3 $%@#$', 'def'],
    ['````;\n````', ';', ''],
    ['~~~ aa ``` ~~~\nfoo\n~~~', 'aa ``` ~~~', 'foo'],
    ['```\n``` aaa\n```', null, '``` aaa'],
    ['```js\na\n```\t\nb', 'js', 'a'],
    ['```js\na\n```~~\nb\n```', 'js', 'a\n```~~\nb'],
    ['    a simple\n      indented code block', null, 'a simple\n  indented code block'],
    ['    chunk1\n      \n      chunk2', null, 'chunk1\n  \n  chunk2'],
    ['  \tfoo\tbaz', null, 'foo\tbaz'],
    // An item indented by more than its text is common, and so is a step whose code is indented by less.
    ['- a\n\n    ```js\n    x\n    ```\n- b', 'js', 'x'],
    ['1. a\n  ```js\n  x\n  ```\n2. b', 'js', 'x'],
    ['1. a\n   ```sh\n   x\n   ```\n   more\n2. b', 'sh', 'x'],
    // Not part of the specification: `marked` has no tabs in lists.
    ['1. a\n\n   ```make\n   all:\n   \techo\tx\n   ```', 'make', 'all:\n\techo\tx'],
    // The definitions of a note are none of its code.
    ['[a][b]\n\n[b]: https://a.b\n\n```js\nx', 'js', 'x'],
  ] as const) {
    assert.deepEqual(readCode(source), [language, code], source)
    const note = new NoteMarkdown(source)
    assert.equal(note.save(note.doc), source)
  }
  for (const source of ['``\nfoo\n``', '``` ```\naaa', '``` aa ```\nfoo', 'Foo\n    bar']) assert.equal(new NoteMarkdown(source).doc.child(0).type.name, 'paragraph')
})

test('edited code keeps the form of its block', () => {
  for (const [source, code, expected] of [
    ['~~~~    js  title="a"  \na\\_b &lt;\n~~~~~~~  \n', 'a\\_b &lt;X', '~~~~    js  title="a"  \na\\_b &lt;X\n~~~~~~~  \n'],
    ['``` a\\_b\nx\n`````\n', 'y', '``` a\\_b\ny\n`````\n'],
    ['  ```js\n  a\n b\n  ```\n', 'a\nb\nc', '  ```js\n  a\n b\n  c\n  ```\n'],
    ['~~~js\na\nb\n~~~\n', 'a\n  b', '~~~js\na\n  b\n~~~\n'],
    ['```\naaa\n    ```\n```\n', 'aaa\n    ```X', '```\naaa\n    ```X\n```\n'],
    ['a\n\n    x\n      y\n\n    z\n\nb\n', 'x\n  y\n\nz\n  1', 'a\n\n    x\n      y\n\n    z\n      1\n\nb\n'],
    ['a\n\n\tx\n\nb\n', 'y', 'a\n\n\ty\n\nb\n'],
    // Around it as well.
    ['* a_b\n\n  ```sh\n  echo \\_x\n  ```\n\n* c & d\n', 'echo \\_y', '* a_b\n\n  ```sh\n  echo \\_y\n  ```\n\n* c & d\n'],
    ['-   a\n\n    ```js\n    if (x)\n      y\n    ```\n\n-   b_c\n', 'if (x)\n  z', '-   a\n\n    ```js\n    if (x)\n      z\n    ```\n\n-   b_c\n'],
    ['- a\n\n  ```js\n  x\n\n  y\n  ```\n\n- b\n', 'x\ny', '- a\n\n  ```js\n  x\n  y\n  ```\n\n- b\n'],
    ['- a\n\n    ```js\n    x\n    ```\n- b\n', 'x\n\ny', '- a\n\n    ```js\n    x\n\n    y\n    ```\n- b\n'],
    ['1. a\n\n   ```make\n   all:\n   \techo\n   ```\n', 'all:\n\techo x', '1. a\n\n   ```make\n   all:\n   \techo x\n   ```\n'],
    ['1. a_b\n   ```sh\n   x\n   ```\n   more\n2. c\n', 'y', '1. a_b\n   ```sh\n   y\n   ```\n   more\n2. c\n'],
    ['> a\n> ```js\n> x\n> ```\n> b\n', 'y', '> a\n> ```js\n> y\n> ```\n> b\n'],
    ['- a\n\n      x\n\n- b\n', 'y\n  z', '- a\n\n      y\n        z\n\n- b\n'],
    ['-\n      x\n- b\n', 'y', '-\n      y\n- b\n'],
    ['> a\n>\n>     x\n', 'y', '> a\n>\n>     y\n'],
    ['> a\n>\n> \t\tx\n', 'y', '> a\n>\n>     y\n'],
    ['>```js\n>x\n>```\n', 'x\n\ny', '>```js\n>x\n>\n>y\n>```\n'],
    ['```js\r\nx\r\n```\r\n', 'x\ny', '```js\r\nx\r\ny\r\n```\r\n'],
  ] as const) assert.equal(edit(source, { code }), expected)
})

test('code that holds a fence, or starts or ends with blank lines, stays in its block', () => {
  for (const [source, code, expected] of [
    ['```js\nx\n```\n', 'a\n```js\nb\n````\n~~~~', '`````js\na\n```js\nb\n````\n~~~~\n`````\n'],
    ['~~~js\nx\n~~~\n', 'a\n```\nb', '~~~js\na\n```\nb\n~~~\n'],
    ['~~~js\nx\n~~~\n', 'a\n~~~', '~~~~js\na\n~~~\n~~~~\n'],
    ['```js\nx\n```\n', '\nx\n\n', '```js\n\nx\n\n\n```\n'],
    ['```js\nx\n```\n', '', '```js\n```\n'],
    ['    x\n', '```\nx\n```', '    ```\n    x\n    ```\n'],
    ['    x\n', 'x\n', '```\nx\n\n```\n'],
    ['    x\n', '', '```\n```\n'],
    ['```js\nx', 'y', '```js\ny\n```'],
  ] as const) assert.equal(edit(source, { code }), expected)
})

test('another language keeps the rest of the block', () => {
  for (const [source, language, expected] of [
    ['```js title="a.js"\nx\n```\n', 'python', '```python title="a.js"\nx\n```\n'],
    ['~~~~    js  {1,3}  \nx\n~~~~~\n', 'c++', '~~~~    c++  {1,3}\nx\n~~~~~\n'],
    ['  ```js\n x\n  ```\n', 'c#', '  ```c#\n x\n  ```\n'],
    ['```js\nx\n```\n', '', '```\nx\n```\n'],
    ['```js title="a.js"\nx\n```\n', '', '```text title="a.js"\nx\n```\n'],
    ['```\nx\n```\n', 'objective-c', '```objective-c\nx\n```\n'],
    // A "`" in the info string of a "```" block would make it a line of text.
    ['```js\nx\n```\n', 'a`b', '~~~a`b\nx\n~~~\n'],
    ['~~~js\nx\n~~~\n', '~b', '~~~ ~b\nx\n~~~\n'],
    ['a\n\n    x\n      y\n\nb\n', 'js', 'a\n\n```js\nx\n  y\n```\n\nb\n'],
    ['- a\n\n      x\n\n- b\n', 'js', '- a\n\n  ```js\n  x\n  ```\n\n- b\n'],
    ['* a\n\n  ~~~js x\n  y\n  ~~~\n* b\n', 'go', '* a\n\n  ~~~go x\n  y\n  ~~~\n* b\n'],
    ['>~~~js\n>x\n>~~~\n', 'go', '>~~~go\n>x\n>~~~\n'],
  ] as const) assert.equal(edit(source, { language }), expected)
})

test('the language is found in every kind of info string', () => {
  for (const [info, language, other, none] of [
    ['', '', 'go', ''],
    ['js', 'js', 'go', ''],
    ['JavaScript', 'JavaScript', 'go', ''],
    ['js title="a.js" {1,3}', 'js', 'go title="a.js" {1,3}', 'text title="a.js" {1,3}'],
    ['{.python .numberLines}', 'python', '{.go .numberLines}', '{.text .numberLines}'],
    ['{.python}', 'python', '{.go}', ''],
    ['{r, echo=FALSE}', 'r', '{go, echo=FALSE}', '{text, echo=FALSE}'],
    ['rust,no_run', 'rust', 'go,no_run', 'text,no_run'],
    ['js{1,3}', 'js', 'go{1,3}', 'text{1,3}'],
    ['js:src/a.js', 'js', 'go:src/a.js', 'text:src/a.js'],
    ['title="a.js"', '', 'go title="a.js"', 'title="a.js"'],
    ['{1,3}', '', 'go {1,3}', '{1,3}'],
    ['c++', 'c++', 'go', ''], ['c#', 'c#', 'go', ''], ['objective-c++', 'objective-c++', 'go', ''], ['asp.net', 'asp.net', 'go', ''], ['.env', '.env', 'go', ''],
    ['diff-js', 'diff-js', 'go', ''], ['shell-session', 'shell-session', 'go', ''], ['foo\\+bar', 'foo+bar', 'go', ''],
  ] as const) {
    assert.deepEqual([languageOf(info), withLanguage(info, 'go'), withLanguage(info, '')], [language, other, none], info)
    assert.equal(languageOf(withLanguage(info, 'c++')), 'c++')
  }
  assert.equal(withLanguage('js', ' Shell  Session '), 'Shell-Session')
})

test('text around code keeps its place', () => {
  const type = (source: string, line: string): string => {
    const note = new NoteMarkdown(source)
    let at = 0
    note.doc.descendants((node, pos) => { if (node.type.name === 'paragraph' && node.textContent === line) at = pos + 1 + node.content.size })
    return note.save(new Transform(note.doc).insert(at, note.doc.type.schema.text('X')).doc)
  }
  for (const [source, line, expected] of [
    ['1. a_b\n   ```sh\n   x\n   ```\n   more\n2. c\n', 'more', '1. a_b\n   ```sh\n   x\n   ```\n   moreX\n2. c\n'],
    ['1. a_b\n   ```sh\n   x\n   ```\n   more\n2. c\n', 'c', '1. a_b\n   ```sh\n   x\n   ```\n   more\n2. cX\n'],
    ['> a\n> ~~~js\n> x\n> ~~~~\n> b\n', 'a', '> aX\n> ~~~js\n> x\n> ~~~~\n> b\n'],
    ['- a\n\n      x\n\n- b\n', 'b', '- a\n\n      x\n\n- bX\n'],
    ['- a\n\n    ``` js title="a"\n   x\n    ```\n- b\n', 'b', '- a\n\n    ``` js title="a"\n   x\n    ```\n- bX\n'],
    // A closing fence that looks like the opening one, tabs that are wider than the indentation, and code of one empty line.
    ['1. a\n\n    ```\n    x\n   ```\n2. b\n', 'b', '1. a\n\n    ```\n    x\n   ```\n2. bX\n'],
    ['1. a\n   ```make\n   all:\n\tcc\n\t\tcc\n   ```\n2. b\n', 'b', '1. a\n   ```make\n   all:\n\tcc\n\t\tcc\n   ```\n2. bX\n'],
    ['- a\n  ```\n\n  ```\n- b\n', 'b', '- a\n  ```\n\n  ```\n- bX\n'],
    // A list indented by more than its text. The full-width space is the author's.
    ['1. a\n\n    ```sh\n    x\n    ```\n\n    **c** d\n    e\n\n2. b\n', 'b', '1. a\n\n    ```sh\n    x\n    ```\n\n    **c** d\n    e\n\n2. bX\n'],
    ['- a\n\n    c  \n    d\n\n- b\n', 'b', '- a\n\n    c  \n    d\n\n- bX\n'],
    ['- a\n\n    c\n\n- b\n', 'c', '- a\n\n  cX\n\n- b\n'],
    ['- a\n\n    \u3000c\n\n- b\n', '\u3000c', '- a\n\n  \u3000cX\n\n- b\n'],
  ] as const) assert.equal(type(source, line), expected)
})

test('code that moves in a list, or into one, keeps all of its lines', () => {
  const save = (source: string, change: (tr: Transform) => Transform): string => {
    const note = new NoteMarkdown(source)
    const saved = note.save(change(new Transform(note.doc)).doc)
    assert.equal(readCode(saved)[1], readCode(source)[1], saved)
    return saved
  }
  /** Without its text, an item starts with the code. */
  const emptied = (source: string, line: string): string => save(source, (tr) => {
    tr.doc.descendants((node, at) => { if (node.type.name === 'paragraph' && node.textContent === line) tr.delete(at + 1, at + 1 + node.content.size) })
    return tr
  })
  assert.equal(emptied('- a\n    ```py\n    if x:\n        y\n    ```\n- b\n', 'a'), '- ```py\n  if x:\n      y\n  ```\n- b\n')
  assert.equal(emptied('- b\n  - a\n      ```py\n      if x:\n          y\n      ```\n', 'a'), '- b\n  - ```py\n    if x:\n        y\n    ```\n')
  // Indented code is no fence, whatever it says, and below the `&nbsp;` of an empty item no code.
  assert.equal(emptied('- a\n\n      ```js\n      x\n      ```\n- b\n', 'a'), '-\n      ```js\n      x\n      ```\n- b\n')
  assert.equal(emptied('- b\n  - a\n\n        x\n  - c\n', 'a'), '- b\n  - ```\n    x\n    ```\n  - c\n')
  // Some of these lines look the same in both places.
  const code = 'all:\n\techo a\nclean:\n\trm b'
  assert.equal(save(`\`\`\`make\n${code}\n\`\`\`\n\nend\n`, (tr) => {
    const { schema } = tr.doc.type
    return tr.replaceWith(0, tr.doc.child(0).nodeSize, schema.node('bulletList', null, schema.node('listItem', null, [schema.node('paragraph'), tr.doc.child(0)])))
  }), `- \`\`\`make\n${code.replace(/^/gm, '  ')}\n  \`\`\`\n\nend\n`)
})

test('indented code stays as it is below a list that does not take it in', () => {
  for (const source of ['# a\n\n   - b\n\n    x\n\nend\n', '100. b\n\n    x\n\nend\n', '-    b\n-    c\n\n    x\n\nend\n']) {
    const note = new NoteMarkdown(source)
    assert.equal(note.save(note.doc), source)
    assert.equal(note.save(new Transform(note.doc).insert(note.doc.content.size - 1, note.doc.type.schema.text('X')).doc), source.replace('end', 'endX'))
  }
})

test('code goes on into nothing, and nothing takes it in', () => {
  const swap = (source: string, change: (doc: Node) => readonly Node[]): string => {
    const note = new NoteMarkdown(source)
    const nodes = change(note.doc)
    const saved = note.save(note.doc.copy(Fragment.from(nodes)))
    assert.deepEqual(new NoteMarkdown(saved).doc.children.map(node => [node.type.name, node.textContent]), nodes.map(node => [node.type.name, node.textContent]))
    return saved
  }
  const text = (doc: Node, words: string): Node => doc.type.schema.node('paragraph', null, doc.type.schema.text(words))
  const list = (doc: Node, words: string): Node => doc.type.schema.node('bulletList', null, doc.type.schema.node('listItem', null, text(doc, words)))
  assert.equal(swap('```js\nx\n', doc => [doc.child(0), text(doc, 'after')]), '```js\nx\n```\n\nafter\n')
  assert.equal(swap('a\r\n\r\n~~~~js\r\nx', doc => [doc.child(1), doc.child(0)]), '~~~~js\r\nx\r\n~~~~\r\n\r\na')
  assert.equal(swap('a\n\n    x\n\nb\n', doc => [list(doc, 'a'), doc.child(1), doc.child(2)]), '- a\n\n```\nx\n```\n\nb\n')
  assert.equal(swap('    x\n\nb\n\n    y\n', doc => [doc.child(0), doc.child(2)]), '    x\n\n```\ny\n```\n')
  // The empty line below code that an editor adds is no text.
  const note = new NoteMarkdown('```js\nx')
  assert.equal(note.save(note.doc.copy(Fragment.from([note.doc.child(0), note.doc.type.schema.node('paragraph')]))), '```js\nx')
})

test('a copy of code says its language to other programs, and all of it to a note', () => {
  const toDOM = (source: string): unknown => { const { node } = codeOf(new NoteMarkdown(source).doc); return node.type.spec.toDOM!(node) }
  assert.deepEqual(toDOM('```js title="a.js"\nx\n```'), ['pre', { 'data-language': 'js title="a.js"' }, ['code', { class: 'language-js' }, 0]])
  assert.deepEqual(toDOM('```c++\nx\n```'), ['pre', { 'data-language': 'c++' }, ['code', { class: 'language-c++' }, 0]])
  assert.deepEqual(toDOM('    x'), ['pre', {}, ['code', {}, 0]])
})

test('no list of notes shows a fence', () => {
  for (const source of ['> ```js\n> x\n> ```', '- ```js\n  x\n  ```', '1. ~~~\n   x\n   ~~~']) assert.deepEqual(summaryOf(source), { title: 'x', snippet: '' })
})

test('fences are found as in the file', () => {
  assert.deepEqual(fencedAt(' ~~~  js x \n a\n ~~~~\t\nb'), { raw: ' ~~~  js x \n a\n ~~~~\t', opening: ' ~~~  ', info: 'js x', code: 'a', missing: '' })
  assert.deepEqual(fencedAt('```js'), { raw: '```js', opening: '```', info: 'js', code: '', missing: '```' })
  assert.equal(fencedAt('```a`b\n```'), undefined)
  assert.equal(fencedAt('    ```\n    ```'), undefined)
})

test('code stands beside a bullet or starts a quote as it did', () => {
  for (const [before, next, after] of [['- ', '  ', '- b_c\n'], ['* ', '  ', '* b_c\n'], ['1. ', '   ', '2. b_c\n'], ['-   ', '    ', ''], ['> - ', '>   ', '> - b_c\n'], ['- a\n  - ', '    ', ''], ['- [ ] a\n  ', '  ', ''], ['> ', '> ', '> more\n'], ['> a_b\n> ', '> ', '> more\n']] as const) {
    const noteOf = (code: string, info: string): string => `${before}~~~${info}\n${next}${code}\n${next}~~~\n${after}`
    assert.equal(edit(noteOf('x', 'js a="b"'), { code: 'y', language: 'go' }), noteOf('y', 'go a="b"'))
  }
})

test('random edits of code leave every other line as it was', () => {
  const lines = ['x', '  y', '', '\tz', 'a\\_b &lt; c', '* q', '- r', '1. s', '# t', '> u', '```', '```js', '~~~', '    ```', '````', '~~~~ ', 'a  ', '| a | b |', '---', '`v`', '_w_', '中文']
  for (let seed = 1; seed <= Number(process.env.FUZZ_ROUNDS ?? 400); seed += 1) {
    const random = randomFrom(seed)
    const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)]!
    const code = Array.from({ length: 2 + Math.floor(random() * 5) }, () => pick(lines))
    const fence = pick(['`', '~']).repeat(5)
    const [before, next, after] = pick([['a_b \\* c\n\n', '', '\n\nend & more\n'], ['* a_b\n\n', '  ', '\n\n* c & d\n'], ['-   a\n\n', '    ', '\n\n-   b_c\n'], ['1. a\n', '   ', '\n2. b_c\n'], ['- a\n    - n_n\n\n', '      ', '\n- z\n'], ['> q_q\n>\n', '> ', '\n>\n> more\n']] as const)
    const indent = next + ' '.repeat(pick([0, 0, 1, 2, 3]))
    const noteOf = (code: readonly string[], info: string): string => before + [fence + info, ...code, fence].map(line => line === '' ? next.trimEnd() : indent + line).join('\n') + after
    const edited = [...code]
    edited.splice(Math.floor(random() * code.length), pick([0, 1]), pick(lines))
    assert.equal(edit(noteOf(code, 'js  a="b"'), { code: edited.join('\n'), language: 'go' }), noteOf(edited, 'go  a="b"'), `seed ${seed}`)
  }
})
