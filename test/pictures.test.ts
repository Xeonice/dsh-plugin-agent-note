/** Pictures of notes: kept on disk through the page API. */
import assert from 'node:assert/strict'
import { mkdir, readFile, readdir, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'
import { broughtAlong } from '../src/images.ts'
import { MAX_IMAGE_BYTES, imageNameOf, type NoteChange, type NoteList } from '../src/shared.ts'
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
  // What is left of a margin nobody could read may be the only other place that has it.
  const damaged = join(library, '.c.md.damaged-1')
  await writeFile(damaged, `![](${one.slice('../'.length)})`)
  await change({ kind: 'purge', paths: [trashed] })
  assert.equal((await images(library)).length, 1)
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

test('a note shows its pictures in a folder that gets another name just then', async () => {
  const { library, session, change, add } = await pages()
  const agent = session('a')
  for (let round = 0; round < 40; round++) {
    await mkdir(join(library, 'F'))
    const { path } = await agent.write(`plan-${round}`, 'text')
    await agent.write(`plan-${round}`, `![](${await add(path, PNG)})`)
    const moving = agent.manage('move', { path, folder: 'F' }).then(() => true, () => false)
    await pause(round % 5)
    await change({ kind: 'renameFolder', folder: 'F', name: 'G' })
    // It is refused when the folder has its other name already.
    const note = await moving ? join(library, 'G', basename(path)) : path
    assert.deepEqual(await readFile(join(dirname(note), /\((.+)\)/.exec(await readFile(note, 'utf8'))![1]!)), PNG)
    await rm(note)
    await rm(join(library, 'G'), { recursive: true })
  }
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

test('what is typed into a note while it is moved shows the pictures where the note is now', async () => {
  const { library, add, put, change } = await pages()
  await change({ kind: 'createFolder', name: 'Work' })
  const path = join(library, 'a.md')
  const [one, two] = [await add(path, PNG), await add(path, JPEG)]
  const before = `# A\n\n![one](${one})\n\n![two](${two} "Two")\n\n\`![one](${one})\`\n`
  await put(path, before)
  const now = await readFile((await change({ kind: 'move', path, folder: 'Work' })).path!, 'utf8')
  assert.notEqual(now, before)
  assert.equal(broughtAlong(`${before}\nMore: ![one](${one})\n`, before, now), `${now}\nMore: ![one](../${one})\n`)
  // Taking one out is typing as well.
  assert.equal(broughtAlong(`![two](${two})`, before, now), `![two](../${two})`)
  assert.equal(broughtAlong(before, before, `${now}and more`), undefined)
  assert.equal(broughtAlong(before, before, now.replace(`![one](../${one})`, 'one')), undefined)
})

test('an address is a picture of the shelf only when it names one file there', () => {
  for (const [address, name] of [['.assets/a.png', 'a.png'], ['./.assets/a.PNG', 'a.PNG'], ['../../.assets/%E5%9B%BE-1.webp', '图-1.webp'], ['.assets/a b (1)@2x.png', 'a b (1)@2x.png'], ['.assets/100%.png', '100%.png']]) assert.equal(imageNameOf(address!), name)
  for (const address of ['a.png', 'x/.assets/a.png', '/.assets/a.png', '.assets/a/b.png', '.assets/a.svg', '.assets/.a.png', '.assets/%', '.assets/a%2fb.png', 'https://a.b/.assets/a.png']) {
    assert.equal(imageNameOf(address), undefined, address)
  }
})
