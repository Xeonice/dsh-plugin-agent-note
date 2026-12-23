import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Node } from '@tiptap/pm/model'
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state'
import { ReplaceStep, Transform } from '@tiptap/pm/transform'
import { MarkdownDoc } from '../src/client/editor/markdown.ts'
import { showBlocks } from '../src/client/editor/show.ts'
import { find, randomFrom } from './editor.ts'

/** What a change from outside does to a document that shows `doc`: the parts it replaces, and what is saved after it. */
function showIn(doc: Node, text: string, caret?: number): { tr: Transaction; replaced: string[]; saved: string } {
  const note = new MarkdownDoc(text, doc.type.schema)
  const { tr } = EditorState.create({ doc, ...caret === undefined ? {} : { selection: TextSelection.create(doc, caret) } })
  showBlocks(tr, note.doc.children)
  const replaced = tr.steps.flatMap((step, at) => step instanceof ReplaceStep ? [`${tr.docs[at]!.textBetween(step.from, step.to, '|')}→${step.slice.content.textBetween(0, step.slice.content.size, '|')}`] : [])
  return { tr, replaced, saved: note.save(tr.doc) }
}

/** Show `after` in `before`, with the caret at the `¦` of both. */
function assertCaret(before: string, after: string): Transaction {
  const [was, now] = [before.replace('¦', ''), after.replace('¦', '')]
  const { tr, saved } = showIn(new MarkdownDoc(was).doc, now, find(new MarkdownDoc(before).doc, '¦'))
  assert.equal(saved, now)
  const [{ doc }, at] = [tr, tr.selection.head]
  const marked = new Transform(doc).insert(at, doc.type.schema.text('¦')).doc
  assert.equal(marked.textBetween(0, marked.content.size, '|'), new MarkdownDoc(after).doc.textBetween(0, marked.content.size, '|'), `${JSON.stringify(before)} → ${JSON.stringify(after)}`)
  return tr
}

test('a change from outside replaces the blocks that differ and no others', () => {
  const { doc } = new MarkdownDoc('# a\n\nb\n\nc\n')
  const paragraph = doc.type.schema.nodes.paragraph!.create()
  // The user just pressed Enter, once in the middle and once at the end.
  const typing = new Transform(doc).insert(doc.content.size, paragraph).insert(3, paragraph).doc
  const code = new MarkdownDoc('```js\naa\nb\n```\n').doc
  const cases: [Node, string, string[]][] = [
    [doc, '# a\n\nb\n\nc\n', []],
    [typing, '# a\n\nb\n\nc\n', []],
    [typing, '# a\n\nb\n\nC\n', ['c→C']],
    [typing, '# a\n\nb\n\nc\n\nd\n', ['→d']],
    [typing, '# a\n\nc\n', ['b→']],
    [doc, 'new\n\n# a\n\nb\n\nc\n', ['→new']],
    // Of one text only a part, as the caret may be in the rest of it.
    [code, '```js\naaa // c\nb\n```\n', ['→a // c']],
    [code, '```js\na\nb\n```\n', ['a→']],
    [code, '```ts\naa\nb\n```\n', []],
  ]
  for (const [doc, text, expected] of cases) {
    const { replaced, saved } = showIn(doc, text)
    assert.deepEqual(replaced, expected, text)
    assert.equal(saved, text)
  }
})

test('the caret stays in its item, cell or quote while others around it change', () => {
  const cases = [
    // The next items, the one before, the ticks, and all of these at once.
    ['- [ ] 跑测试¦\n- [ ] 更新文档\n- [ ] 通知同事\n', '- [ ] 跑测试¦\n- [ ] 更新文档和日志\n- [ ] 通知同事\n- [ ] 写周报\n'],
    ['- [ ] a\n- [ ] b¦\n', '- [ ] new\n- [ ] a\n- [ ] b¦\n'],
    ['- [ ] a\n- [ ] b¦\n- [ ] c\n', '- [x] a\n- [ ] b¦\n- [x] c\n'],
    ['- [ ] a¦\n- [ ] b\n', '- [x] a¦\n- [ ] b\n'],
    ['- [ ] one\n- [ ] two¦\n- [ ] three\n', '- [x] one!\n- [x] two¦\n- [ ] four\n- [ ] three\n'],
    ['- a\n  - b\n  - c¦\n- d\n', '- a\n  - B\n  - c¦\n  - x\n- d!\n'],
    ['1. a¦\n2. b\n', '1. a¦\n2. b\n3. c\n'],
    ['1. a¦\n2. b\n', '3. a¦\n4. b\n'],
    ['> a¦\n>\n> b\n', '> a¦\n>\n> B\n'],
    ['| a | b |\n| --- | --- |\n| 1¦ | 2 |\n', '| a | b |\n| --- | --- |\n| 1¦ | 3 |\n| 4 | 5 |\n'],
    ['| a | b |\n| --- | --- |\n| 1 | 2¦ |\n', '| a | n | b |\n| :-: | --- | --- |\n| 1 | 0 | 2¦ |\n'],
    ['# a¦\n\nb\n', '## a¦\n\nb\n'],
    ['a¦\n\n- b\n', 'new\n\na¦\n\n- c\n'],
    // Its own changes too, and one that looks like it comes before it.
    ['- [ ] Fix the parser¦\n', '- [ ] Fix typo\n- [x] Fix the parser¦\n'],
    ['# T\n\nFix the parser today¦\n', '# T\n\nFirst the lexer\n\nFix the parser today¦, then ship\n'],
    ['| a | b |\n| --- | --- |\n| fix parser¦ | open |\n', '| a | b |\n| --- | --- |\n| fix lexer | open |\n| fix parser¦ | done |\n'],
    // As many as there were, but not the same ones.
    ['intro\n\nsave user table¦\n\nold end\n', 'intro\n\nnotes menu\n\nsave user table¦.\n'],
    ['- [ ] one\n- [ ] two things¦\n', '- [x] two things¦\n- [ ] three\n'],
    ['- [ ] short¦\n- [ ] a long one that goes on\n', '- [ ] short¦\n- [ ] quite another text\n'],
    ['- old title\n  - part¦\n', '- renamed\n  - part¦\n  - more\n'],
    // On both sides of it in one text.
    ['```js\none()\ntwo¦()\nthree()\n```\n', '```js\nONE()\ntwo¦()\nTHREE()\n```\n'],
    ['alpha one\nbeta¦ two\ngamma\n', 'Alpha one\nbeta¦ two\nGamma\n'],
    ['a [link](https://a.b) and **bold¦** text\n', 'one [link](https://a.b) and **bold¦** texts\n'],
    ['```js\ncheck 8¦2\n```\n', '```js\ncheck 83\ncheck 8¦2\n```\n'],
    ['```js\nconst path = "/tmp"\nrun()¦\n```\n', '```js\nimport { readFile } from \'node:fs\'\nrun()¦\n```\n'],
    ['```js\n}\n¦}\n}\nlast\n```\n', '```js\nfirst\n}\n¦}\n}\nlast!\n```\n'],
    // What is added right at the caret goes behind it, and a new text takes the place of the old one.
    ['- [ ] run te¦\n', '- [ ] run te¦ (passed)\n'],
    ['- [ ] run te¦ on every push\n', '- [ ] run te¦ (passed) on every push\n'],
    ['我们今天¦修复登录页面的问题\n', '我们今天¦先修复登录页面的问题\n'],
    ['fix¦ the parser and lexer\n', 'fix¦ both the parser and lexer\n'],
    ['fix the parser¦ in core\n', 'fix the lexers¦ in core\n'],
    ['- one\n- two¦\n- three\n', '- one\n- 老王¦\n- three\n'],
    ['para¦\n', '# para¦\n'],
    ['ab¦c\n\nother\n', '🟢¦\n\nother\n'],
    // It may have become something else around it.
    ['some text¦ here\n', '- some text¦ here\n'],
    ['some text¦ here\n', '> some text¦ here\n'],
    ['- a\n- b¦\n', '- [ ] new\n- [ ] a\n- [ ] b¦\n'],
    ['- alpha\n- beta¦\n- gamma\n', '- alpha\n  - beta¦\n- gamma\n'],
    ['- a\n- beta¦\n', '- a <kbd>k</kbd>\n- beta¦\n'],
    // Or be gone. The next key must not take the rule away.
    ['# T\n\nintro¦\n\n---\n\nrest\n', '# T¦\n\n---\n\nrest\n'],
    ['- a\n- some text¦\n', '- a\n\n  - [ ] b\n\n    c\n- some text¦\n'],
    ['one¦\n\ntwo\n', '| what |\n| --- |\n| zero |\n| one¦ |\n| two |\n'],
  ]
  for (const [before, after] of cases as [string, string][]) assertCaret(before, after)
})

test('the caret stays in its line, whatever happens to the lines around it', () => {
  const random = randomFrom(23)
  const some = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)]!
  let next = 0
  const line = (): string => `${some(['fix', 'fix the', '修复', 'add', 'check'])} ${some(['parser', 'lexer', '登录', 'menu'])} ${next += 1}`
  const shapes: ((lines: readonly { text: string; done: boolean }[]) => string)[] = [
    lines => lines.map(({ text, done }) => `- [${done ? 'x' : ' '}] ${text}\n`).join(''),
    lines => lines.map(({ text }, at) => `${at + 1}. ${text}\n`).join(''),
    lines => lines.map(({ text }) => `${text}\n`).join('\n'),
    lines => lines.map(({ text }) => `> ${text}\n`).join('>\n'),
    lines => `| what | done |\n| --- | --- |\n${lines.map(({ text, done }) => `| ${text} | ${done ? 'yes' : 'no'} |\n`).join('')}`,
    lines => `- all\n${lines.map(({ text, done }) => `  - [${done ? 'x' : ' '}] ${text}\n`).join('')}`,
    lines => `\`\`\`js\n${lines.map(({ text }) => `${text}\n`).join('')}\`\`\`\n`,
  ]
  for (let round = 0; round < Number(process.env.FUZZ_ROUNDS ?? 600); round += 1) {
    const shape = some(shapes)
    let lines = Array.from({ length: 1 + Math.floor(random() * 5) }, () => ({ text: line(), done: random() < 0.3 }))
    const own = some(lines)
    const place = random() < 0.5 ? own.text.length : Math.floor(random() * own.text.length)
    own.text = `${own.text.slice(0, place)}¦${own.text.slice(place)}`
    const before = shape(lines)
    for (let changes = 1 + Math.floor(random() * 3); changes > 0; changes -= 1) {
      const at = Math.floor(random() * lines.length)
      some([
        () => { lines = lines.toSpliced(at, 0, { text: line(), done: false }) },
        () => { lines = lines.filter((other, index) => index !== at || other.text.includes('¦')) },
        () => { lines = lines.with(at, { ...lines[at]!, done: !lines[at]!.done }) },
        () => { lines = lines.with(at, { ...lines[at]!, text: `${lines[at]!.text} more` }) },
      ])()
    }
    assertCaret(before, shape(lines))
  }
})

test('a file in which every line changes is shown at once, and the caret stays', () => {
  const rows = Array.from({ length: 4000 }, (_, at) => at)
  const table = (row: (at: number) => string): string => `| a | b |\n| --- | --- |\n${rows.map(row).join('')}`
  for (const [before, after] of [
    [table(at => `| row ${at}${at === 2000 ? '¦' : ''} | 1 |\n`), table(at => `| row ${at}${at === 2000 ? '¦' : ''} | 2 |\n`) + '| new | 2 |\n'],
    [rows.map(at => `- [ ] task ${at}${at === 5 ? '¦' : ''}\n`).join(''), '- [ ] new\n' + rows.map(at => `- [x] task ${at}${at === 5 ? '¦' : ''}\n`).join('')],
  ] as const) {
    // Each step keeps a list of all rows.
    assert.ok(assertCaret(before, after).steps.length < 1500)
  }
})

test('an empty line of the user is neither in the file nor in the way', () => {
  const { doc } = new MarkdownDoc('- note\n- [ ] a\n\n- [ ] b\n')
  const paragraph = doc.type.schema.nodes.paragraph!.create()
  const typing = new Transform(doc).insert(doc.content.size - doc.lastChild!.nodeSize, paragraph).doc
  for (const text of ['- note\n- [x] a\n\n- [x] b\n', '- note\n- [x] a\n\n- [ ] b\n', '- note\n- [ ] a\n\n- [ ] b\n\nmore\n']) assert.equal(showIn(typing, text).saved, text)
})

test('empty lines do not pile up with each change', () => {
  let { doc } = new MarkdownDoc('x\n\n    code\n\n  ')
  for (const text of ['y\n\n    code\n\n  ', 'y\n\n    codes\n\n  ', 'y\n\n    codes\n\n\t\nz\n']) {
    const { tr, saved } = showIn(doc, text)
    assert.equal(saved, text)
    doc = tr.doc
  }
  assert.equal(doc.childCount, 3)
})

test('the title of an empty file is the title of what comes', () => {
  const { heading, paragraph } = new MarkdownDoc('').doc.type.schema.nodes
  // As an editor starts.
  let doc = paragraph!.schema.node('doc', null, [paragraph!.create()])
  for (const text of ['', '# Title\n\ntext\n', '', 'text\n', '']) {
    // Tiptap keeps an empty paragraph at the end.
    if (doc.lastChild!.childCount > 0 || doc.childCount === 1) doc = new Transform(doc).insert(doc.content.size, paragraph!.create()).doc
    const { tr, saved } = showIn(doc, text)
    assert.equal(saved, text)
    doc = tr.doc
    if (text === '') assert.equal(doc.firstChild!.type, heading)
    const shown = doc.children.filter(node => node.type !== paragraph || node.childCount > 0)
    assert.deepEqual(shown.map(String), new MarkdownDoc(text).doc.children.map(String))
  }
})

test('a change from outside always ends in what is in the file, whatever changed', () => {
  const random = randomFrom(11)
  const some = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)]!
  const word = (): string => some(['a', 'b', 'aa', 'ab', '甲', '甲乙', '**b**', '`c`', 'x y'])
  const list = (mark: (at: number) => string, indent = ''): string => Array.from({ length: 1 + Math.floor(random() * 4) }, (_, at) =>
    `${indent}${mark(at)}${word()}${indent === '' && random() < 0.3 ? `\n${list(some([() => '- ', () => '- [ ] ']), ' '.repeat(mark(at).startsWith('1') ? 3 : 2))}` : ''}`).join('\n')
  const block = (): string => some([
    word, () => `# ${word()}`, () => `## ${word()}`, () => list(() => '- '), () => list(() => some(['- [ ] ', '- [x] '])), () => list(at => `${at + 1}. `), () => '---',
    () => `> ${word()}\n>\n> ${word()}`, () => `\`\`\`${some(['', 'js'])}\n${word()}\n${word()}\n\`\`\``, () => `| ${word()} | ${word()} |\n| --- | --- |${`\n| ${word()} | ${word()} |`.repeat(Math.floor(random() * 3))}`,
  ])()
  for (let round = 0; round < Number(process.env.FUZZ_ROUNDS ?? 600); round += 1) {
    const blocks = Array.from({ length: 1 + Math.floor(random() * 4) }, block)
    const before = `${blocks.join('\n\n')}\n`
    for (let changes = Math.floor(random() * 3); changes >= 0; changes -= 1) blocks.splice(Math.floor(random() * (blocks.length + 1)), Math.floor(random() * 2), ...random() < 0.7 ? [block()] : [])
    // Now and then only a word or a tick in what was there.
    const after = random() < 0.5 ? before.replace(some([/a/g, /b(?=\n)/, /\[ \]/, /- /]), found => found === '- ' ? '- new\n- ' : found === '[ ]' ? '[x]' : 'c') : `${blocks.join('\n\n')}\n`
    const { tr, saved } = showIn(new MarkdownDoc(before).doc, after)
    tr.doc.check()
    assert.equal(saved, after, `from ${JSON.stringify(before)}`)
    assert.ok(new MarkdownDoc(after, tr.doc.type.schema).doc.eq(tr.doc), `${JSON.stringify(before)} → ${JSON.stringify(after)}`)
  }
})
