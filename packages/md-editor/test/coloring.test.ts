/** The colours of code: that they stand where the text is, and that reading in pieces changes nothing. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getSchema } from '@tiptap/core'
import { EditorState, TextSelection, type Plugin } from '@tiptap/pm/state'
import type { DecorationSet } from '@tiptap/pm/view'
import { codeColors, readCode, type Highlight } from '../src/client/editor/coloring.ts'
import { Languages } from '../src/client/editor/languages.ts'
import { MarkdownDoc } from '../src/client/editor/markdown.ts'
import { editorExtensions } from '../src/client/editor/schema.ts'
import { randomFrom } from './editor.ts'

const LANGUAGES = new Languages(['js', 'jsx', 'py', 'sh', 'bash', 'cpp', 'cs', 'yaml'], path =>
  ({ js: 'javascript', jsx: 'javascript', py: 'python', sh: 'shellscript', bash: 'shellscript', cpp: 'cpp', cs: 'csharp', yaml: 'yaml' })[path.split('.').at(-1)!])

/** Like dsh's: line by line, with words, and with comments and texts that go over several lines. */
const highlight: Highlight = (code) => {
  let inside: '*/' | '`' | undefined
  const lines = code.split(/\r?\n/).map(line => [...line.matchAll(/\/\*|\*\/|`|\w+|\s+|[^\w\s]/g)].map(([text]) => {
    const was = inside
    if (inside === undefined && (text === '/*' || text === '`')) inside = text === '`' ? '`' : '*/'
    else if (text === inside) inside = undefined
    const color = (was ?? inside) === '*/' ? 'comment' : (was ?? inside) === '`' ? 'string' : text === 'const' ? 'keyword' : /^\d+$/.test(text) ? 'constant' : 'foreground'
    return { text, style: { color: `var(--shiki-${color})` } }
  }))
  return lines.length > 1 && lines.at(-1)!.length === 0 ? lines.slice(0, -1) : lines
}

const schema = getSchema(editorExtensions)
const [plugin] = (codeColors(LANGUAGES).config.addProseMirrorPlugins as () => Plugin[])()
const open = (source: string): EditorState => EditorState.create({ doc: new MarkdownDoc(source, schema).doc, plugins: [plugin!] })
const settle = (state: EditorState): EditorState => {
  for (let step = 0; step < 100; step += 1) state = state.apply(state.tr.setMeta(plugin!.spec.key!, {}))
  return state
}
const withGrammar = (state: EditorState, language: string): EditorState => state.apply(state.tr.setMeta(plugin!.spec.key!, { language, highlight }))
const colored = (state: EditorState): string[] => (plugin!.props.decorations!.call(plugin!, state) as DecorationSet).find()
  .sort((a, b) => a.from - b.from).map(({ from, to, spec }) => `${(spec as { color: string }).color.slice(12, -1)} ${state.doc.textBetween(from, to, '\n')}`)

test('a fence says its language in many ways', () => {
  const cases: [string | null, string | undefined][] = [
    [null, 'plain'], ['text', 'plain'], ['js', 'javascript'], ['JavaScript', 'javascript'], ['js title="a.js"', 'javascript'], ['js{1,3}', 'javascript'], ['cpp,ignore', 'cpp'],
    ['py:src/a.py', 'python'], ['{.python .numbers}', 'python'], ['C++', 'cpp'], ['c#', 'csharp'], ['zsh', undefined], ['shell', 'shellscript'], ['mermaid', undefined], ['constructor', undefined],
  ]
  for (const [info, id] of cases) {
    const found = LANGUAGES.of(info)
    assert.equal(typeof found === 'object' ? found.id : found, id, String(info))
  }
})

test('colours stand where the text is, whatever comes before them', () => {
  const state = withGrammar(open('# 标题 😀\n\n```js\n\n\tconst 😀 = `中文\t👨‍👩‍👧` \nconst\t1\n\n\n```\n\n- 项\n\n  ```js\n  const 2\n  ```\n\n```mermaid\nconst\n```\n\n```\nconst\n```\n'), 'javascript')
  assert.deepEqual(colored(state), ['keyword const', 'string `中文\t👨‍👩‍👧`', 'keyword const', 'constant 1', 'keyword const', 'constant 2'])
})

test('line ends of any kind keep colours in their place', () => {
  const code = 'const 1\r\n\r\nconst 2\n\n\n  const\r\n'
  assert.deepEqual(readCode(code, highlight).colors.map(({ from, to }) => code.slice(from, to)), ['const', '1', 'const', '2', 'const'])
})

test('read in pieces and after any change, code has the colours of a full read', () => {
  const random = randomFrom(7)
  const parts = ['const a = 1\n', '\n', '\n', '/*\n', '*/\n', '`a ', 'const', ' ', '  indented 2\n', '中😀', '\r\n']
  const pick = (): string => parts[Math.floor(random() * parts.length)]!
  const whole = (code: string): string => JSON.stringify(readCode(code, text => highlight(text), undefined, Infinity).colors)
  for (let round = 0; round < 300; round += 1) {
    let code = Array.from({ length: 30 }, pick).join('')
    let known = readCode(code, highlight).pieces
    for (let edit = 0; edit < 10; edit += 1) {
      const from = Math.floor(random() * code.length)
      code = code.slice(0, from) + pick() + code.slice(from + Math.floor(random() * 3))
      // Without empty lines there are no cuts: this is the full read.
      const full = highlight(code)!.flat().filter(({ text, style }) => text.trim() !== '' && style.color !== 'var(--shiki-foreground)').map(({ text }) => text).join('').replace(/\s/g, '')
      const read = readCode(code, highlight, known)
      assert.equal(read.colors.map(({ from, to }) => code.slice(from, to)).join('').replace(/\s/g, ''), full, JSON.stringify(code))
      assert.equal(JSON.stringify(read.colors), whole(code))
      known = read.pieces
    }
  }
})

test('typing reads one piece, and a comment that is opened reaches as far as it goes', () => {
  let read = 0
  const counting: Highlight = (code) => { read += code.length; return highlight(code) }
  const source = Array.from({ length: 200 }, (_, at) => `const a${at} = ${at}\n  const b\n`).join('\n')
  let state = open(`\`\`\`js\n${source}\`\`\`\n`)
  state = settle(state.apply(state.tr.setMeta(plugin!.spec.key!, { language: 'javascript', highlight: counting })))
  const all = colored(state).length
  assert.equal(all, 200 * 3)
  read = 0
  state = state.apply(state.tr.insertText('x', 1))
  assert.ok(read < 100, `${read} characters`)
  assert.equal(colored(state).length, all - 1)
  state = settle(state.apply(state.tr.insertText('/*', 1)))
  assert.equal(colored(state).filter(line => !line.startsWith('comment')).length, 0)
  state = settle(state.apply(state.tr.delete(1, 4)))
  assert.equal(colored(state).length, all)
})

test('while an input method writes, colours only move', () => {
  let state = withGrammar(open('```js\nconst a\n```\n'), 'javascript')
  state = state.apply(state.tr.insertText('ni', 8).setMeta('composition', 1))
  state = state.apply(state.tr.insertText('/*', 1).setMeta('composition', 1))
  assert.deepEqual(colored(state), ['keyword const'])
  assert.deepEqual(colored(settle(state)), ['comment /*const ani'])
})

test('another language or none, a deleted block and an undone one', () => {
  let state = withGrammar(open('```js\nconst a\n```\n\ntext\n'), 'javascript')
  const plain = state.apply(state.tr.setNodeMarkup(0, undefined, { language: 'zzz' }))
  assert.deepEqual(colored(plain), [])
  assert.deepEqual(colored(plain.apply(plain.tr.setNodeMarkup(0, undefined, { language: 'jsx' }))), ['keyword const'])
  const { firstChild } = state.doc
  state = state.apply(state.tr.delete(0, firstChild!.nodeSize))
  assert.deepEqual(colored(state), [])
  state = state.apply(state.tr.insert(state.doc.content.size, firstChild!))
  assert.deepEqual(colored(state), ['keyword const'])
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1)))
  assert.deepEqual(colored(state), ['keyword const'])
})
