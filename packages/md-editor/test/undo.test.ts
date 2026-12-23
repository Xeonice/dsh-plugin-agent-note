import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Editor } from '@tiptap/core'
import { closeHistory, undoDepth } from '@tiptap/pm/history'
import { MarkdownDoc } from '../src/client/editor/markdown.ts'
import { editorExtensions } from '../src/client/editor/schema.ts'
import { showBlocks } from '../src/client/editor/show.ts'
import { dispatchTheirs } from '../src/client/editor/undo.ts'
import { randomFrom, withPlugins } from './editor.ts'

/** An editor as it is on a page: `text` is on disk, `theirs` puts another text there. */
function opened(source: string) {
  const file = new MarkdownDoc(source)
  const editor = new Editor({ element: null, extensions: editorExtensions, content: file.doc.toJSON() })
  withPlugins(editor)
  let last = file
  return {
    editor,
    text: () => last.save(editor.state.doc),
    theirs: (change: (text: string) => string) => {
      last = new MarkdownDoc(change(last.save(editor.state.doc)), editor.schema)
      const { tr } = editor.state
      showBlocks(tr, last.doc.children)
      if (tr.docChanged) dispatchTheirs(editor, tr)
    },
    /** Put the caret at the end of the text that is `at`. */
    goTo: (at: string) => { editor.state.doc.descendants((node, position) => { if (node.isTextblock && node.textContent === at) editor.commands.setTextSelection(position + 1 + node.content.size) }) },
    type: (text: string) => { editor.view.dispatch(editor.state.tr.insertText(text)) },
    undoAll: () => { for (let step = 0; editor.commands.undo(); step += 1) assert.ok(step < 200) },
  }
}

test('undo takes back what the user typed and leaves what someone else wrote', () => {
  const { editor, text, theirs, goTo, type, undoAll } = opened('- [ ] a\n- [ ] b\n')
  goTo('a')
  type('!')
  theirs(text => text.replace('b', 'B').replace(/$/, '- [ ] c\n'))
  assert.equal(text(), '- [ ] a!\n- [ ] B\n- [ ] c\n')
  undoAll()
  assert.equal(text(), '- [ ] a\n- [ ] B\n- [ ] c\n')
  assert.equal(editor.can().undo(), false)
  while (editor.commands.redo());
  assert.equal(text(), '- [ ] a!\n- [ ] B\n- [ ] c\n')
})

test('undo ends before a step that would take what someone else wrote with it', () => {
  const { editor, text, theirs, goTo, type, undoAll } = opened('- a\n')
  goTo('a')
  editor.commands.splitListItem('listItem')
  type('b')
  const canUndo: boolean[] = []
  editor.on('transaction', () => { canUndo.push(editor.can().undo()) })
  theirs(() => '- a\n- theirs\n- b\n')
  assert.deepEqual(canUndo, [false])
  // Later steps are not affected, not even one that follows at once.
  type('!')
  assert.equal(text(), '- a\n- theirs\n- b!\n')
  undoAll()
  assert.match(text(), /^- a\n- theirs\n- b?\n$/)
  assert.ok(undoDepth(editor.state) > 0)
  assert.equal(editor.can().undo(), false)
})

test('undo goes on to work once the oldest steps are dropped', () => {
  const { editor, text, theirs, goTo, type } = opened('- a\n')
  goTo('a')
  const typeSteps = (count: number): void => { for (let step = 0; step < count; step += 1) editor.view.dispatch(closeHistory(editor.state.tr.insertText('.'))) }
  typeSteps(115)
  editor.commands.splitListItem('listItem')
  type('b')
  theirs(text => text.replace('\n- b', '\n- theirs\n- b'))
  assert.equal(editor.can().undo(), false)
  const dots = (): number => text().split('.').length - 1
  for (let round = 0; round < 6; round += 1) {
    typeSteps(5)
    const now = dots()
    assert.equal(editor.can().undo(), true)
    for (let step = 0; step < 5; step += 1) editor.commands.undo()
    assert.equal(dots(), now - 5)
    typeSteps(30)
  }
  while (editor.commands.undo());
  assert.match(text(), /^- a\.+\n- theirs\n- b\.*\n$/)
})

test('what the user typed stays theirs to undo, also when the file says it in another way', () => {
  for (const typed of ['see https://example.com now', 'me@example.com', '<https://a.b>', '**q ']) {
    const { text, theirs, goTo, type, undoAll } = opened('above\n\nmine\n')
    goTo('mine')
    type(` ${typed}`)
    theirs(text => text.replace('above', 'above, by an agent'))
    undoAll()
    assert.equal(text(), 'above, by an agent\n\nmine\n', typed)
  }
})

test('a line someone else adds stays whole, also when it starts like that of the user', () => {
  for (const [before, start, end, theirLine] of [['```js\nlet x\n```\n', '\nconst ', 'a = 1', 'const b = 2'], ['Names\n', '\nMr. ', 'Smith', 'Mr. Brown'], ['one\n', ' two', ' three', 'x']] as const) {
    const { editor, text, theirs, goTo, type, undoAll } = opened(before)
    const line = editor.state.doc.firstChild!.textContent
    goTo(line)
    type(start)
    editor.view.dispatch(closeHistory(editor.state.tr))
    type(end)
    theirs(text => text.replace(`${line}${start}`, start.startsWith('\n') ? `${line}\n${theirLine}${start}` : `${line} ${theirLine}${start}`))
    undoAll()
    assert.equal(text(), before.replace(line, start.startsWith('\n') ? `${line}\n${theirLine}` : `${line} ${theirLine}`))
  }
})

test('undo changes nothing in a node that took the place of the one the user changed', () => {
  const { editor, text, theirs, undoAll } = opened('- [ ] z\n- [x] pay rent\n')
  const at = editor.state.doc.content.size - editor.state.doc.lastChild!.lastChild!.nodeSize - 1
  assert.equal(editor.state.doc.nodeAt(at)?.type.name, 'taskItem')
  editor.view.dispatch(editor.state.tr.setNodeMarkup(at, undefined, { checked: false }))
  assert.equal(text(), '- [ ] z\n- [ ] pay rent\n')
  theirs(() => '- [ ] z\n- [ ] delete the backups\n')
  undoAll()
  assert.equal(text(), '- [ ] z\n- [ ] delete the backups\n')
})

test('whatever the user and someone else do, undo never loses a word of the other', () => {
  const random = randomFrom(5)
  const some = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)]!
  let [undone, kept] = [0, 0]
  for (let round = 0; round < Number(process.env.FUZZ_ROUNDS ?? 300); round += 1) {
    const { editor, text, theirs, goTo, type, undoAll } = opened(some(['- [ ] one\n- [ ] two\n', '1. one\n2. two\n\nthree\n', 'one\n\ntwo\n', '- one\n  - two\n- three\n', '| one | two |\n| --- | --- |\n| three | four |\n', '> one\n>\n> two\n']))
    const words: string[] = []
    for (let turn = 0; turn < 8; turn += 1) {
      const blocks: string[] = []
      editor.state.doc.descendants((node) => { if (node.isTextblock) blocks.push(node.textContent) })
      if (random() < 0.7) {
        goTo(some(blocks))
        some([() => { type(`m${turn}`) }, () => editor.commands.first(({ commands }) => [() => commands.splitListItem('taskItem'), () => commands.splitListItem('listItem'), () => commands.splitBlock()]), () => editor.commands.toggleBulletList(), () => editor.commands.toggleTaskList(), () => editor.commands.toggleBold(), () => editor.commands.joinBackward()])()
      } else {
        const word = `theirs${round}x${turn}`
        theirs((text) => {
          const lines = text.split('\n')
          const at = Math.floor(random() * lines.length)
          const changed = lines.toSpliced(at, 0, (/^\s*(?:- (?:\[.\] )?|\d+\. |> )/.exec(lines[at] ?? '')?.[0] ?? '') + word).join('\n')
          return changed
        })
        if (text().includes(word)) words.push(word)
      }
    }
    const before = words.filter(word => text().includes(word))
    const depth = undoDepth(editor.state)
    undoAll()
    for (const word of before) assert.ok(text().includes(word), `${word} is gone from ${text()}`)
    undone += depth - undoDepth(editor.state)
    kept += undoDepth(editor.state)
  }
  assert.ok(undone > kept, `${undone} steps were taken back and ${kept} not`)
})

test('undo and redo pass over steps that no longer change anything', () => {
  const { editor, text, theirs, goTo, type } = opened('- [ ] a\n- [ ] b\n- [ ] c\n')
  const typeAt = (at: string, what: string) => {
    editor.view.dispatch(closeHistory(editor.state.tr))
    goTo(at)
    type(what)
  }
  typeAt('a', '1')
  typeAt('b', '2')
  typeAt('b2', '3')
  typeAt('c', '4')
  // Someone removes the item that two of the four steps are about.
  theirs(text => text.replace('- [ ] b23\n', ''))
  assert.equal(text(), '- [ ] a1\n- [ ] c4\n')
  const seen = (['undo', 'undo', 'redo', 'redo'] as const).map((command) => {
    editor.commands[command]()
    return text()
  })
  assert.deepEqual(seen, ['- [ ] a1\n- [ ] c\n', '- [ ] a\n- [ ] c\n', '- [ ] a1\n- [ ] c\n', '- [ ] a1\n- [ ] c4\n'])
  // With nothing but such steps left, one press is the last.
  theirs(() => '- [ ] c4\n')
  editor.commands.undo()
  editor.commands.undo()
  assert.equal(text(), '- [ ] c\n')
  assert.equal(editor.can().undo(), false)
})
