/** Pictures of notes: kept on disk through the page API, and put into the text by the editor. */
import assert from 'node:assert/strict'
import { mkdir, readFile, readdir, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { Editor } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'
import { AllSelection, type Selection } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import { NoteMarkdown } from '../src/client/editor/markdown.ts'
import { describe, dropPlace, placePictures, waitingPictures } from '../src/client/editor/pictures.ts'
import { noteExtensions } from '../src/client/editor/schema.ts'
import { MAX_IMAGE_BYTES, imageNameOf, type NoteChange, type NoteList } from '../src/shared.ts'
import { withPlugins } from './editor.ts'
import { setup } from './host.ts'

const PNG = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.from('one')])
const JPEG = Buffer.concat([Buffer.from('\xff\xd8\xff\xe0', 'latin1'), Buffer.from('two')])

async function pages() {
  const host = await setup()
  const urlOf = (endpoint: string, query: Record<string, string> = {}): string => `${host.url}/${endpoint}?${new URLSearchParams(query)}`
  const ok = async (response: Response): Promise<Record<string, string>> => {
    const body = await response.json() as Record<string, string>
    assert.equal(response.status, 200, JSON.stringify(body))
    return body
  }
  const list = async (): Promise<NoteList> => await ok(await fetch(urlOf('notes'))) as unknown as NoteList
  const { library } = await list()
  return {
    ...host, list, library,
    change: async (change: NoteChange) => ok(await fetch(urlOf('change'), { method: 'POST', body: JSON.stringify(change) })),
    put: async (path: string, text: string) => { await ok(await fetch(urlOf('note', { path }), { method: 'PUT', body: JSON.stringify({ text }) })) },
    post: (path: string, data: Buffer) => fetch(urlOf('image', { path }), { method: 'POST', body: new Uint8Array(data) }),
    add: async (path: string, data: Buffer) => (await ok(await fetch(urlOf('image', { path }), { method: 'POST', body: new Uint8Array(data) }))).address!,
    get: (path: string, address: string) => fetch(urlOf('image', { path, address })),
    images: (shelf: string) => readdir(join(shelf, '.assets')).catch(() => []),
  }
}

test('a picture is kept beside the notes, once, under an address that leads to the file', async () => {
  const { library, add, get, put, list, images } = await pages()
  const top = join(library, 'a.md')
  await mkdir(join(library, 'Work'))
  // A new note has no file until its first text or picture is saved.
  const address = await add(top, PNG)
  assert.match(address, /^\.assets\/[0-9a-f]{16}\.png$/)
  const below = await add(join(library, 'Work/b.md'), PNG)
  assert.equal(below, `../${address}`)
  for (const [note, written] of [[top, address], [join(library, 'Work/b.md'), below]] as const) {
    assert.deepEqual(await readFile(join(dirname(note), written)), PNG)
    const shown = await get(note, written)
    assert.deepEqual([shown.status, shown.headers.get('content-type'), Buffer.from(await shown.arrayBuffer())], [200, 'image/png', PNG])
  }
  assert.equal((await images(library)).length, 1)
  await put(top, `# A\n\n![](${address})\n`)
  // Neither the pictures nor their directory show up among the notes.
  const { notes, folders } = await list()
  assert.deepEqual([notes.map(({ title }) => title), folders], [['A'], ['Work']])
})

test('only pictures are taken, and only pictures of the shelf are given out', async () => {
  const { base, library, root, session, post, get, file, images } = await pages()
  const note = join(library, 'a.md')
  const refusal = async (response: Response) => [response.status, (await response.json() as { code: string }).code]
  assert.deepEqual(await refusal(await post(note, Buffer.from('<svg onload="alert(1)"/>'))), [415, 'NOT_AN_IMAGE'])
  assert.deepEqual(await refusal(await post(note, Buffer.alloc(0))), [415, 'NOT_AN_IMAGE'])
  assert.deepEqual(await refusal(await post(note, Buffer.concat([PNG, Buffer.alloc(MAX_IMAGE_BYTES)]))), [413, 'IMAGE_TOO_LARGE'])
  assert.deepEqual(await refusal(await post(join(base, 'elsewhere.md'), PNG)), [400, 'NOT_A_NOTE'])
  assert.deepEqual(await images(library), [])

  await session('a').write('plan', 'x')
  await mkdir(join(root, '.dsh/notes/.assets'))
  await writeFile(join(root, 'secret.png'), PNG)
  await writeFile(join(root, '.dsh/notes/.assets/shot.png'), PNG)
  await symlink(join(root, 'secret.png'), join(root, '.dsh/notes/.assets/link.png'))
  assert.equal((await get(file('plan'), '.assets/shot.png')).status, 200)
  for (const address of ['.assets/link.png', '.assets/gone.png', '.assets/../../../secret.png', '.assets/..%2f..%2f..%2fsecret.png', '../../secret.png', join(root, 'secret.png'), 'plan.md', '']) {
    assert.deepEqual(await refusal(await get(file('plan'), address)), [404, 'NO_IMAGE'], address)
  }
})

test('pictures follow a note between folders and into the user\'s library', async () => {
  const { library, root, session, add, get, put, change, file, images } = await pages()
  await mkdir(join(library, 'Work'))
  const note = join(library, 'a.md')
  const address = await add(note, PNG)
  await put(note, `![one](${address})\n\nSee \`.assets/none.png\` and [it](${address} "t").\n`)
  await utimes(note, new Date(2020, 0, 1), new Date(2020, 0, 1))
  const moved = (await change({ kind: 'move', path: note, folder: 'Work' })).path!
  assert.equal(await readFile(moved, 'utf8'), `![one](../${address})\n\nSee \`.assets/none.png\` and [it](../${address} "t").\n`)
  // Moving is not editing.
  assert.equal((await stat(moved)).mtimeMs, new Date(2020, 0, 1).getTime())
  const back = (await change({ kind: 'move', path: moved, folder: '' })).path!
  assert.equal(await readFile(back, 'utf8'), `![one](${address})\n\nSee \`.assets/none.png\` and [it](${address} "t").\n`)

  // An agent names its own files; two notes show one of them.
  const agents = join(root, '.dsh/notes')
  await session('a').write('plan', '![两](.assets/%E5%9B%BE.jpg) ![](.assets/shared.png)\n')
  await session('a').write('other', '![](./.assets/shared.png)\n')
  await mkdir(join(agents, '.assets'))
  await writeFile(join(agents, '.assets/图.jpg'), JPEG)
  await writeFile(join(agents, '.assets/shared.png'), PNG)
  const kept = (await change({ kind: 'move', path: file('plan'), folder: 'Work' })).path!
  const [, two] = /^!\[两\]\(\.\.\/(\.assets\/[0-9a-f]{16}\.jpg)\) !\[\]\(\.\.\/\.assets\/[0-9a-f]{16}\.png\)\n$/.exec(await readFile(kept, 'utf8'))!
  assert.deepEqual(Buffer.from(await (await get(kept, `../${two}`)).arrayBuffer()), JPEG)
  assert.deepEqual(await images(agents), ['shared.png'])
  assert.equal((await images(library)).length, 2)
})

test('pictures stay for as long as a note shows them, and go with the last one', async () => {
  const { library, add, get, put, change, images } = await pages()
  await mkdir(join(library, 'Work'))
  const [a, b] = [join(library, 'Work/a.md'), join(library, 'b.md')]
  const [one, two] = [await add(a, PNG), await add(a, JPEG)]
  await put(a, `![](${one}) ![](${two})`)
  await put(b, `![](${one.slice('../'.length)})`)
  await change({ kind: 'deleteFolder', folder: 'Work' })
  const deleted = join(library, '.trash/Work/a.md')
  assert.equal((await get(deleted, one)).status, 200)
  const restored = (await change({ kind: 'restore', path: deleted })).path!
  assert.deepEqual([restored, (await get(restored, two)).status], [a, 200])
  const purge = async (path: string): Promise<void> => { await change({ kind: 'purge', paths: [(await change({ kind: 'trash', path })).path!] }) }
  await purge(a)
  assert.deepEqual(await images(library), [one.split('/').at(-1)])
  // The other note is in the trash, where it can still be restored from.
  const trashed = (await change({ kind: 'trash', path: b })).path!
  assert.equal((await images(library)).length, 1)
  await change({ kind: 'purge', paths: [trashed] })
  assert.deepEqual(await images(library), [])
})

test('pictures an agent names in its own way are shown and kept, however their address is written', async () => {
  const { library, root, session, get, change, file, images } = await pages()
  const agents = join(root, '.dsh/notes')
  await mkdir(join(agents, '.assets'), { recursive: true })
  const written: [string, string][] = [
    ['login page.png', '![](.assets/login%20page.png)'], ['icon@2x.png', '![](.assets/icon@2x.png)'], ['shot (1).png', '![](<.assets/shot (1).png>)'],
    ['a(b).png', '![](.assets/a(b).png "t")'], ['snake_case.png', '![](.assets/snake\\_case.png)'], ['ref.png', '![][p]\n\n[p]:.assets/ref.png'],
    ['html.png', '<img src=".assets/html.png">'], ['100%.png', '<img alt="" src=\'.assets/100%.png\'>'],
  ]
  for (const [index, [name]] of written.entries()) await writeFile(join(agents, '.assets', name), Buffer.concat([PNG, Buffer.from(String(index))]))
  const code = '`![](.assets/ref.png)` and see .assets/ref.png\n\n```sh\nopen .assets/ref.png "![](.assets/ref.png)"\n```\n\n- ~~~\n  <img src=".assets/ref.png">\n  ~~~\n'
  await session('a').write('plan', `${written.map(([, text]) => text).join('\n\n')}\n\n${code}`)
  for (const address of ['.assets/login%20page.png', '.assets/a(b).png', '.assets/100%.png']) assert.equal((await get(file('plan'), address)).status, 200, address)

  await mkdir(join(library, 'Work'))
  const text = await readFile((await change({ kind: 'move', path: file('plan'), folder: 'Work' })).path!, 'utf8')
  assert.equal(text.match(/\.\.\/\.assets\/[0-9a-f]{16}\.png/g)?.length, written.length, text)
  assert.equal(text.slice(text.indexOf('`![]')), code)
  assert.deepEqual([(await images(library)).length, await images(agents)], [written.length, []])
})

test('a picture stays while any text in the directory names it, listed as a note or not', async () => {
  const { root, session, change, file, images } = await pages()
  const agents = join(root, '.dsh/notes')
  await mkdir(join(agents, '.assets'), { recursive: true })
  await mkdir(join(agents, 'archive'))
  const others: [string, string][] = [
    ['my plan.md', '![](.assets/a.png)'], ['archive/old.md', '![](../.assets/a.png)'], ['OLD.MD', '![](.assets/A.png)'], ['escaped.md', '![](.assets/\\a.png) ![](.assets/%61.png)'],
    ['page.html', '<img src=.assets/a.png>'], ['code.md', '`.assets/a.png`'],
  ]
  for (const [name, text] of others) {
    await writeFile(join(agents, '.assets/a.png'), PNG)
    await writeFile(join(agents, name), text)
    await session('a').write('plan', '![](.assets/a.png)')
    await change({ kind: 'move', path: file('plan'), folder: '' })
    assert.deepEqual(await images(agents), ['a.png'], name)
    await rm(join(agents, name))
  }
  await session('a').write('plan', '![](.assets/a.png)')
  await change({ kind: 'move', path: file('plan'), folder: '' })
  assert.deepEqual(await images(agents), [])
})

test('what an agent saves while its note is being moved is kept', async () => {
  const { root, session, change, file } = await pages()
  await mkdir(join(root, '.dsh/notes/.assets'), { recursive: true })
  const names = ['a', 'b', 'c']
  for (const name of names) await writeFile(join(root, `.dsh/notes/.assets/${name}.png`), Buffer.concat([PNG, Buffer.alloc(8 * 1024 * 1024, name)]))
  await session('a').write('plan', names.slice(0, 2).map(name => `![](.assets/${name}.png)`).join('\n'))
  const move = change({ kind: 'move', path: file('plan'), folder: '' })
  await new Promise((resolve) => { setTimeout(resolve, 5) })
  // Wherever the note is by now, no text may get lost: it is either in the moved note or in a new one.
  await writeFile(file('plan'), 'new text ![](.assets/c.png)\n')
  const moved = await readFile((await move).path!, 'utf8')
  const left = await readFile(file('plan'), 'utf8').catch(() => '')
  assert.match(moved + left, /new text/)
  if (left === '') assert.match(moved, /^new text !\[\]\(\.assets\/[0-9a-f]{16}\.png\)\n$/)
})

test('a link in place of the picture directory leads neither to other files nor to their deletion', async () => {
  const { base, root, session, post, get, change, file, list } = await pages()
  const photos = join(base, 'photos')
  await mkdir(photos)
  await writeFile(join(photos, 'cat.png'), PNG)
  await session('a').write('plan', '![](.assets/cat.png)')
  await symlink(photos, join(root, '.dsh/notes/.assets'))
  assert.equal((await get(file('plan'), '.assets/cat.png')).status, 404)
  assert.equal((await post(file('plan'), JPEG)).status, 403)
  const { path } = await change({ kind: 'trash', path: file('plan') })
  await change({ kind: 'purge', paths: [path!] })
  assert.deepEqual([(await list()).notes, await readdir(photos)], [[], ['cat.png']])
})

test('moving a note that cannot be read as text leaves its bytes alone', async () => {
  const { library, change } = await pages()
  await mkdir(join(library, 'Work'))
  const bytes = Buffer.concat([Buffer.from('![](.assets/a.png) '), Buffer.from([0xff, 0xfe, 0x00])])
  await writeFile(join(library, 'a.md'), bytes)
  assert.deepEqual(await readFile((await change({ kind: 'move', path: join(library, 'a.md'), folder: 'Work' })).path!), bytes)
})

test('an address is a picture of the shelf only when it names one file there', () => {
  for (const [address, name] of [['.assets/a.png', 'a.png'], ['./.assets/a.PNG', 'a.PNG'], ['../../.assets/%E5%9B%BE-1.webp', '图-1.webp'], ['.assets/a b (1)@2x.png', 'a b (1)@2x.png'], ['.assets/100%.png', '100%.png']]) assert.equal(imageNameOf(address!), name)
  for (const address of ['a.png', 'x/.assets/a.png', '/.assets/a.png', '.assets/a/b.png', '.assets/a.svg', '.assets/.a.png', '.assets/%', '.assets/a%2fb.png', 'https://a.b/.assets/a.png']) {
    assert.equal(imageNameOf(address), undefined, address)
  }
})

/** A note open in an editor. `‸` is where the caret is, and a second one ends the selection. */
function open(source: string) {
  const markdown = new NoteMarkdown(source.replaceAll('‸', ''))
  const editor = new Editor({ element: null, extensions: [...noteExtensions, waitingPictures('')], content: new NoteMarkdown(source).doc.toJSON() })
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
  const save = (doc: Node): string => new NoteMarkdown(markdown.save(editor.state.doc), doc.type.schema).save(doc)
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

/** What a note says once pictures are in it and the user has typed "X". */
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

test('a note that is closed while a picture is stored still gets it', async () => {
  const note = open('abc‸\n\ndef\n')
  const placed = note.place(['1'])
  note.close()
  note.uploads.get('1')!.keep()
  await placed
  assert.deepEqual(note.left, ['abc![1](.assets/1.png)\n\ndef\n'])
})

test('a picture dropped beside the text of a table cell goes into that cell', () => {
  const { doc } = new NoteMarkdown('| a | b |\n| - | - |\n| c | d |\n\nend\n')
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
    const { doc } = new NoteMarkdown('x\n')
    const after = new NoteMarkdown('x\n').save(doc.type.create(null, [doc.type.schema.nodes.paragraph!.create(null, doc.type.schema.nodes.image!.create({ src: '.assets/1.png', alt: words }))]))
    assert.equal(after, `![${words}](.assets/1.png)\n`)
    assert.equal(new NoteMarkdown(after).doc.firstChild?.firstChild?.attrs.alt, words)
  }
})
