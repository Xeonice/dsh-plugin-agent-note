import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { ApiError } from '../api.ts'
import { ConflictError, OpenDocument, OpenDocuments, type DocumentIo, type DocumentSnapshot, type Unsaved } from './document.ts'

/** A file with the Host's compare-and-swap rule; `outside` is a change made by anyone else. */
class Disk implements DocumentIo {
  file: DocumentSnapshot | undefined
  writes = 0
  /** Awaited before each save, to hold it in flight or make it fail. */
  beforeWrite: (() => Promise<void>) | undefined
  /** Awaited after each look at the file, to hold back what it saw or make it fail. */
  beforeRead: (() => Promise<void>) | undefined
  /** No two files say the same version, unless one has become the other. */
  static #revision = 0

  constructor(text?: string) { if (text !== undefined) this.outside(text) }

  outside(text: string | undefined): void {
    this.file = text === undefined ? undefined : { text, version: `v${++Disk.#revision}` }
  }

  async read(): Promise<DocumentSnapshot | undefined> {
    const { file } = this
    await this.beforeRead?.()
    return file
  }

  async write(text: string, version: string | undefined): Promise<string | undefined> {
    this.writes += 1
    await this.beforeWrite?.()
    if (this.file?.version !== version) return undefined
    this.outside(text)
    return this.file?.version
  }
}

const NEVER = 60_000

async function open(disk: Disk, autosaveMs = NEVER): Promise<OpenDocument> {
  const document = new OpenDocument(disk, autosaveMs)
  await document.load()
  return document
}

test('opening a note writes nothing', async () => {
  const disk = new Disk('draft')
  const document = await open(disk, 1)
  await document.flush()
  await sleep(10)
  assert.equal(document.getSnapshot().text, 'draft')
  assert.equal(disk.writes, 0)
})

test('typing is saved once it pauses', async () => {
  const disk = new Disk('a')
  const document = await open(disk, 10)
  document.edit('ab')
  document.edit('abc')
  assert.equal(document.getSnapshot().save, 'dirty')
  await sleep(60)
  assert.equal(disk.file?.text, 'abc')
  assert.equal(disk.writes, 1)
  assert.equal(document.getSnapshot().save, 'saved')
})

test('flush includes text typed while a save is in flight', async () => {
  const disk = new Disk('a')
  const document = await open(disk)
  const gate = Promise.withResolvers<void>()
  disk.beforeWrite = () => gate.promise
  document.edit('first')
  const flushed = document.flush()
  document.edit('second')
  gate.resolve()
  await flushed
  assert.equal(disk.file?.text, 'second')
  assert.equal(document.dirty, false)
})

test('an outside change shows up when nothing is unsaved', async () => {
  const disk = new Disk('a')
  const document = await open(disk)
  disk.outside('from the agent')
  await document.sync(disk.file?.version)
  assert.equal(document.getSnapshot().text, 'from the agent')
})

test('an outside change never replaces unsaved text, nor is it overwritten', async () => {
  const disk = new Disk('a')
  const document = await open(disk)
  document.edit('mine')
  disk.outside('theirs')
  await document.sync(disk.file?.version)
  assert.equal(document.getSnapshot().text, 'mine')
  await assert.rejects(document.flush(), ConflictError)
  assert.equal(document.getSnapshot().save, 'conflict')
  assert.equal(disk.file?.text, 'theirs')
  // Still unresolved: more typing must not turn into a save.
  document.edit('mine again')
  await assert.rejects(document.flush(), ConflictError)
  assert.equal(disk.file?.text, 'theirs')
})

test('a conflict resolves to either side', async () => {
  for (const [resolve, expected] of [
    [(document: OpenDocument) => document.keepMine(), 'mine'],
    [(document: OpenDocument) => document.takeTheirs(), 'theirs'],
  ] as const) {
    const disk = new Disk('a')
    const document = await open(disk)
    document.edit('mine')
    disk.outside('theirs')
    await assert.rejects(document.flush(), ConflictError)
    await resolve(document)
    assert.equal(document.getSnapshot().text, expected)
    assert.equal(document.getSnapshot().save, 'saved')
    assert.equal(disk.file?.text, expected)
  }
})

test('keeping my text takes one click, however often the file changed since', async () => {
  const disk = new Disk('a')
  const document = await open(disk)
  document.edit('mine')
  disk.outside('theirs')
  await assert.rejects(document.flush(), ConflictError)
  disk.outside('theirs again')
  await document.keepMine()
  assert.equal(document.getSnapshot().save, 'saved')
  assert.equal(disk.file?.text, 'mine')
})

test('pressing twice, or pressing the other button too, leaves the conflict resolved', async () => {
  for (const [second, expected] of [
    [(document: OpenDocument) => document.keepMine(), 'mine'],
    [(document: OpenDocument) => document.takeTheirs(), 'theirs'],
  ] as const) {
    const disk = new Disk('a')
    const document = await open(disk)
    document.edit('mine')
    disk.outside('theirs')
    await assert.rejects(document.flush(), ConflictError)
    await Promise.all([document.keepMine(), second(document)])
    assert.equal(document.getSnapshot().save, 'saved')
    assert.equal(document.getSnapshot().text, expected)
    assert.equal(disk.file?.text, expected)
  }
})

test('keeping my text recreates a note deleted meanwhile', async () => {
  const disk = new Disk('a')
  const document = await open(disk)
  document.edit('mine')
  disk.outside(undefined)
  await assert.rejects(document.flush(), ConflictError)
  await document.keepMine()
  assert.equal(disk.file?.text, 'mine')
})

test('a rewrite with the same text is not a conflict', async () => {
  const disk = new Disk('a')
  const document = await open(disk)
  document.edit('mine')
  disk.outside('a')
  await document.flush()
  assert.equal(disk.file?.text, 'mine')
})

test('a failed save keeps the text and can be retried', async () => {
  const disk = new Disk('a')
  const document = await open(disk)
  disk.beforeWrite = () => Promise.reject(new Error('offline'))
  document.edit('mine')
  await assert.rejects(document.flush(), /offline/)
  assert.partialDeepStrictEqual(document.getSnapshot(), { phase: 'ready', text: 'mine', save: 'failed', cause: new Error('offline') })
  disk.beforeWrite = undefined
  await document.flush()
  assert.equal(disk.file?.text, 'mine')
})

test('the editor and the review panel share one document', async () => {
  const disk = new Disk('a')
  const documents = new OpenDocuments(() => disk)
  const document = documents.retain('/notes/plan.md')
  assert.equal(documents.retain('/notes/plan.md'), document)
  await sleep(0)
  document.edit('typed just now')
  await documents.flush('/notes/plan.md')
  assert.equal(disk.file?.text, 'typed just now')
  await documents.flush('/notes/never-opened.md')
})

test('closing a note saves it, and keeps text that could not be saved', async () => {
  const disk = new Disk('a')
  const documents = new OpenDocuments(() => disk)
  const document = documents.retain('/notes/plan.md')
  await sleep(0)
  document.edit('mine')
  disk.outside('theirs')
  documents.release(document)
  await sleep(5)
  assert.equal(documents.retain('/notes/plan.md'), document)
  assert.equal(document.getSnapshot().text, 'mine')
  await document.keepMine()
  documents.release(document)
  await sleep(5)
  assert.notEqual(documents.retain('/notes/plan.md'), document)
  assert.equal(disk.file?.text, 'mine')
})

test('a new note gets a file with its first text, and leaves nothing behind without any', async () => {
  const disk = new Disk()
  const documents = new OpenDocuments(() => disk)
  documents.begin('/notes/new.md')
  const empty = documents.retain('/notes/new.md')
  await documents.flush('/notes/new.md')
  documents.syncAll()
  await sleep(0)
  documents.release(empty)
  await sleep(0)
  assert.deepEqual([disk.file, disk.writes], [undefined, 0])

  documents.begin('/notes/new.md')
  const document = documents.retain('/notes/new.md')
  assert.deepEqual(document.getSnapshot(), { phase: 'ready', text: '', save: 'saved' })
  document.edit('# Title')
  await document.flush()
  assert.equal(disk.file?.text, '# Title')
})

test('taking the other side shows what the disk holds by then', async () => {
  const disk = new Disk('a')
  const document = await open(disk)
  document.edit('mine')
  disk.outside('theirs')
  await assert.rejects(document.flush(), ConflictError)
  // Changed once more while the user was choosing; nothing announces it again.
  disk.outside('theirs, later')
  await document.sync()
  document.takeTheirs()
  await sleep(5)
  assert.deepEqual([document.getSnapshot().text, document.getSnapshot().save], ['theirs, later', 'saved'])
})

test('a failed save is repeated once the Host is heard from again', async () => {
  const disk = new Disk('a')
  const document = await open(disk)
  disk.beforeWrite = () => Promise.reject(new Error('offline'))
  document.edit('mine')
  await assert.rejects(document.flush(), /offline/)
  await document.sync()
  assert.equal(document.getSnapshot().save, 'failed')
  disk.beforeWrite = undefined
  await document.sync()
  assert.deepEqual([disk.file?.text, document.getSnapshot().save], ['mine', 'saved'])
})

test('typing something and taking it back leaves nothing to save', async () => {
  const disk = new Disk('a')
  const document = await open(disk)
  document.edit('ab')
  document.edit('a')
  assert.equal(document.getSnapshot().save, 'saved')
  await document.flush()
  assert.equal(disk.writes, 0)
})

test('a closed note that could not be saved is let go once it is', async () => {
  const disk = new Disk('a')
  const documents = new OpenDocuments(() => disk)
  const document = documents.retain('n')
  await document.flush()
  await sleep(1)
  disk.beforeWrite = () => Promise.reject(new Error('offline'))
  document.edit('mine')
  documents.release(document)
  await sleep(5)
  disk.beforeWrite = undefined
  documents.syncAll()
  await sleep(5)
  assert.equal(disk.file?.text, 'mine')
  assert.notEqual(documents.retain('n'), document)
})

test('a slow look at the disk does not bring back what was there before a save', async () => {
  const disk = new Disk('one')
  const document = await open(disk)
  let release!: () => void
  disk.beforeRead = () => new Promise((resolve) => { release = resolve })
  const syncing = document.sync()
  await sleep(0)
  document.edit('one two')
  await document.flush()
  disk.beforeRead = undefined
  release()
  await syncing
  assert.equal(document.getSnapshot().text, 'one two')
  document.edit('one two three')
  await document.flush()
  assert.equal(disk.file?.text, 'one two three')
})

test('text that may be out of date says so until the disk can be read again', async () => {
  const disk = new Disk('a')
  const document = await open(disk)
  const version = document.version
  const tooLarge = new ApiError(413, 'FS_TOO_LARGE', '')
  disk.beforeRead = () => Promise.reject(tooLarge)
  await document.sync()
  assert.deepEqual([document.getSnapshot().text, document.getSnapshot().stale], ['a', tooLarge])
  // Typing something and taking it back changes nothing about that.
  document.edit('ab')
  document.edit('a')
  assert.equal(document.getSnapshot().stale, tooLarge)
  disk.beforeRead = undefined
  await document.sync(version)
  assert.equal(document.getSnapshot().stale, undefined)

  // A file that could not be opened is there as soon as it can be.
  disk.beforeRead = () => Promise.reject(tooLarge)
  const other = await open(disk)
  assert.equal(other.getSnapshot().phase, 'failed')
  disk.beforeRead = undefined
  await other.sync()
  assert.deepEqual([other.getSnapshot().phase, other.getSnapshot().text], ['ready', 'a'])
})

test('a save nobody answered is repeated, one that was refused is not', async () => {
  for (const [error, expected] of [[new TypeError('Failed to fetch'), 'mine'], [new ApiError(502, '', ''), 'mine'], [new ApiError(403, 'OUTSIDE', ''), 'a']] as const) {
    const disk = new Disk('a')
    const document = new OpenDocument(disk, NEVER, 5)
    await document.load()
    disk.beforeWrite = () => Promise.reject(error)
    document.edit('mine')
    await assert.rejects(document.flush(), error)
    await sleep(20)
    assert.equal(document.getSnapshot().save, 'failed')
    disk.beforeWrite = undefined
    await sleep(20)
    assert.equal(disk.file?.text, expected, error.message)
  }
})

test('text that may be out of date still says so after a save that failed', async () => {
  const disk = new Disk('a')
  const document = await open(disk)
  const tooLarge = new ApiError(413, 'FS_TOO_LARGE', '')
  disk.outside('far too long')
  disk.beforeRead = () => Promise.reject(tooLarge)
  await document.sync()
  document.edit('ab')
  await assert.rejects(document.flush(), tooLarge)
  document.edit('a')
  assert.deepEqual([document.getSnapshot().save, document.getSnapshot().stale], ['saved', tooLarge])

  // The save can also be the first to find out.
  disk.beforeRead = undefined
  const other = await open(disk)
  disk.outside('longer still')
  disk.beforeRead = () => Promise.reject(tooLarge)
  other.edit('mine')
  await assert.rejects(other.flush(), tooLarge)
  other.edit('far too long')
  assert.deepEqual([other.getSnapshot().save, other.getSnapshot().stale], ['saved', tooLarge])
  disk.beforeRead = undefined
  await other.sync()
  assert.deepEqual([other.getSnapshot().text, other.getSnapshot().stale], ['longer still', undefined])
})

test('a new note outlives a failed look at the disk', async () => {
  const disk = new Disk()
  const documents = new OpenDocuments(() => disk)
  documents.begin('n')
  const document = documents.retain('n')
  disk.beforeRead = () => Promise.reject(new TypeError('Failed to fetch'))
  await document.sync()
  disk.beforeRead = undefined
  await document.sync()
  assert.deepEqual([document.getSnapshot().phase, document.getSnapshot().stale], ['ready', undefined])
  document.edit('hello')
  await document.flush()
  assert.equal(disk.file?.text, 'hello')
})

test('text from someone else is told apart from what was saved here', async () => {
  const disk = new Disk('a')
  const document = await open(disk)
  let { arrivals } = document
  document.edit('ab')
  await document.flush()
  await document.sync()
  assert.equal(document.arrivals, arrivals)
  disk.outside('theirs')
  await document.sync()
  assert.ok(document.arrivals > arrivals)
  // Also when the user keeps the own text.
  arrivals = document.arrivals
  disk.outside('theirs again')
  document.edit('mine')
  await assert.rejects(document.flush(), ConflictError)
  await document.keepMine()
  assert.ok(document.arrivals > arrivals)
})

test('a click settles only the conflict it was made for', async () => {
  const disk = new Disk('a')
  const document = await open(disk)
  disk.outside('theirs')
  document.edit('mine')
  await assert.rejects(document.flush(), ConflictError)
  const answers: (() => void)[] = []
  disk.beforeRead = () => new Promise((resolve) => { answers.push(resolve) })
  const clicks = [document.keepMine(), document.keepMine()]
  answers.shift()!()
  await clicks[0]
  assert.equal(disk.file?.text, 'mine')
  // The second click is still on its way when an agent writes once more.
  disk.beforeRead = undefined
  document.edit('mine, more')
  disk.outside('much later')
  await assert.rejects(document.flush(), ConflictError)
  answers.shift()!()
  await clicks[1]
  assert.deepEqual([document.getSnapshot().save, disk.file?.text], ['conflict', 'much later'])
})

test('a look that fails late does not question what was seen since', async () => {
  const disk = new Disk('a')
  const document = await open(disk)
  const lose = (): (() => void) => {
    let fail!: () => void
    disk.beforeRead = () => new Promise((_, reject) => { fail = () => { reject(new TypeError('Failed to fetch')) } })
    return () => { fail() }
  }
  const later = [
    () => document.sync(document.version),
    () => document.sync(),
    async () => { document.edit('b'); await document.flush() },
  ]
  for (const next of later) {
    const fail = lose()
    const first = document.sync()
    await sleep(0)
    disk.beforeRead = undefined
    await next()
    fail()
    await first
    assert.deepEqual([document.getSnapshot().save, document.getSnapshot().stale], ['saved', undefined], String(next))
  }

  // The other way round, the later look settles what the first could not.
  const fail = lose()
  const first = document.sync()
  await sleep(0)
  let answer!: () => void
  disk.beforeRead = () => new Promise((resolve) => { answer = resolve })
  const second = document.sync()
  await sleep(0)
  fail()
  await first
  assert.notEqual(document.getSnapshot().stale, undefined)
  answer()
  await second
  assert.equal(document.getSnapshot().stale, undefined)
})

test('a slow second try to open a file leaves alone what was typed meanwhile', async () => {
  const disk = new Disk('one')
  disk.beforeRead = () => Promise.reject(new TypeError('Failed to fetch'))
  const document = await open(disk)
  assert.equal(document.getSnapshot().phase, 'failed')
  const answers: ((error?: Error) => void)[] = []
  disk.beforeRead = () => new Promise((resolve, reject) => { answers.push((error) => { if (error === undefined) resolve(); else reject(error) }) })
  const tries = [document.sync(), document.sync()]
  await sleep(0)
  disk.beforeRead = undefined
  await document.sync()
  document.edit('one, typed')
  await document.flush()
  document.edit('one, typed text')
  answers[0]!()
  answers[1]!(new TypeError('Failed to fetch'))
  await Promise.all(tries)
  assert.deepEqual([document.getSnapshot().phase, document.getSnapshot().text], ['ready', 'one, typed text'])
  await document.flush()
  assert.equal(disk.file?.text, 'one, typed text')
})

test('taking back what was typed shows what changed on disk meanwhile', async () => {
  const disk = new Disk('a')
  const document = await open(disk)
  document.edit('ab')
  disk.outside('from the agent')
  // The one time it is said.
  await document.sync(disk.file?.version)
  document.edit('a')
  await sleep(1)
  assert.deepEqual([document.getSnapshot().text, document.getSnapshot().save], ['from the agent', 'saved'])
  assert.equal(disk.writes, 0)

  // Typing on at once is still safe: that text is unsaved again when the look comes back.
  document.edit('mine')
  disk.outside('from the agent, again')
  document.edit('from the agent')
  document.edit('mine after all')
  await sleep(1)
  assert.equal(document.getSnapshot().text, 'mine after all')
  await assert.rejects(document.flush(), ConflictError)
})

/** Files by path, for documents that go from one place to another. */
function files(...paths: string[]) {
  const disks = new Map(paths.map(path => [path, new Disk(`text of ${path}`)]))
  const diskAt = (path: string): Disk => { if (!disks.has(path)) disks.set(path, new Disk()); return disks.get(path)! }
  const documents = new OpenDocuments(diskAt)
  return {
    documents, diskAt,
    /** What the Host does. The page hears of it later. */
    rename: (from: string, to: string) => { diskAt(to).file = diskAt(from).file; diskAt(from).outside(undefined) },
    /** What the page does once it has heard. */
    follow: (from: string, to: string) => { documents.move(path => path === from ? to : path) },
  }
}

test('a note that is moved while it is written in goes on where it is, with every word', async () => {
  const { documents, diskAt, rename, follow } = files('a')
  const document = documents.retain('a')
  await sleep(0)
  document.edit('typed before')
  rename('a', 'Work/a')
  document.edit('typed before, and after')
  follow('a', 'Work/a')
  // The page shows it by its old path a moment longer.
  assert.equal(documents.pathOf(document), 'Work/a')
  assert.equal(documents.retain('Work/a'), document)
  documents.release(document)
  await sleep(5)
  assert.deepEqual([diskAt('Work/a').file?.text, diskAt('a').file, document.getSnapshot().save], ['typed before, and after', undefined, 'saved'])
  document.edit('and more')
  await documents.flush('Work/a')
  assert.equal(diskAt('Work/a').file?.text, 'and more')
  documents.release(document)
  await sleep(5)
  assert.equal(documents.at('Work/a'), undefined)
})

test('that a note is gone from where it was is no conflict once it is known where it went', async () => {
  const { documents, diskAt, rename, follow } = files('a')
  const document = documents.retain('a')
  await sleep(0)
  document.edit('mine')
  rename('a', 'b')
  await assert.rejects(documents.flush('a'), ConflictError)
  document.edit('mine, and more')
  follow('a', 'b')
  await sleep(5)
  assert.deepEqual([document.getSnapshot().save, diskAt('b').file?.text, diskAt('a').file], ['saved', 'mine, and more', undefined])
})

test('a save, or a look at the disk, that is on its way while the note is moved, says nothing about where it is now', async () => {
  const { documents, diskAt, rename, follow } = files('a', 'c')
  const [document, idle] = [documents.retain('a'), documents.retain('c')]
  await sleep(0)
  const gate = Promise.withResolvers<void>()
  diskAt('a').beforeWrite = diskAt('c').beforeRead = () => gate.promise
  document.edit('mine')
  const saved = documents.flush('a')
  rename('c', 'd')
  const looked = idle.sync()
  rename('a', 'b')
  follow('a', 'b')
  follow('c', 'd')
  const seen: string[] = []
  for (const each of [document, idle]) each.subscribe(() => { seen.push(each.getSnapshot().phase, each.getSnapshot().save) })
  gate.resolve()
  await Promise.all([saved, looked])
  assert.deepEqual([diskAt('b').file?.text, document.getSnapshot().save, idle.getSnapshot().text], ['mine', 'saved', 'text of c'])
  assert.deepEqual(seen.filter(each => each === 'missing' || each === 'conflict'), [])
})

test('what an agent has written into a note that also moved is for the user to decide', async () => {
  const { documents, diskAt, rename, follow } = files('a')
  const document = documents.retain('a')
  await sleep(0)
  document.edit('mine')
  diskAt('a').outside('theirs')
  rename('a', 'b')
  follow('a', 'b')
  await sleep(5)
  assert.equal(document.getSnapshot().save, 'conflict')
  await document.keepMine()
  assert.equal(diskAt('b').file?.text, 'mine')
})

test('what the Host has to change in a file it moves is not a conflict', async () => {
  const disk = new Disk('see x')
  const document = await open(Object.assign(disk, { rebase: (typed: string, before: string, now: string) => now === before.replace('x', '../x') ? typed.replace('x', '../x') : undefined }))
  document.edit('see x and more')
  disk.outside('see ../x')
  await document.flush()
  assert.deepEqual([disk.file?.text, document.getSnapshot().text], ['see ../x and more', 'see ../x and more'])
  document.edit('mine')
  disk.outside('theirs')
  await assert.rejects(document.flush(), ConflictError)
})

test('what the user keeps in a conflict has what the Host had to change in the file it has moved meanwhile', async () => {
  const { documents, diskAt, rename, follow } = files('a')
  const rebase = (typed: string, before: string, now: string): string | undefined => now === before.replace('(x', '(../x') ? typed.replace('(x', '(../x') : undefined
  for (const name of ['a', 'b', 'c']) Object.assign(diskAt(name), { rebase })
  const document = documents.retain('a')
  await sleep(0)
  document.edit('mine ![](x)')
  diskAt('a').outside('theirs ![](x)')
  await assert.rejects(document.flush(), ConflictError)
  rename('a', 'b')
  diskAt('b').outside('theirs ![](../x)')
  follow('a', 'b')
  await sleep(5)
  assert.equal(document.getSnapshot().save, 'conflict')
  await document.keepMine()
  assert.deepEqual([diskAt('b').file?.text, document.getSnapshot().text, document.getSnapshot().save], ['mine ![](../x)', 'mine ![](../x)', 'saved'])
  // The same while the file is looked at again for it.
  document.edit('mine too ![](../x)')
  diskAt('b').outside('theirs too ![](../x)')
  await assert.rejects(document.flush(), ConflictError)
  const gate = Promise.withResolvers<void>()
  diskAt('b').beforeRead = () => gate.promise
  rename('b', 'c')
  const kept = document.keepMine()
  follow('b', 'c')
  gate.resolve()
  await kept
  assert.deepEqual([diskAt('c').file?.text, diskAt('b').file, document.getSnapshot().save], ['mine too ![](../x)', undefined, 'saved'])
})

test('a new note without a file goes along with its folder', async () => {
  const { documents, diskAt, follow } = files()
  documents.begin('Work/new')
  const document = documents.retain('Work/new')
  follow('Work/new', 'Done/new')
  await sleep(5)
  assert.deepEqual(document.getSnapshot(), { phase: 'ready', text: '', save: 'saved' })
  document.edit('# First')
  await documents.flush('Done/new')
  assert.deepEqual([diskAt('Done/new').file?.text, diskAt('Work/new').file], ['# First', undefined])
})

test('a file that is open where another one goes stays the one that is open', async () => {
  const { documents, follow } = files('a', 'b')
  const [a, b] = [documents.retain('a'), documents.retain('b')]
  follow('a', 'b')
  assert.deepEqual([documents.at('a'), documents.at('b')], [a, b])
})

test('a file that is not where it was is not called gone when it is heard meanwhile that it has moved', async () => {
  const { documents, diskAt, rename, follow } = files('a', 'c')
  const [a, c] = [documents.retain('a'), documents.retain('c')]
  await sleep(0)
  const seen: string[] = []
  for (const each of [a, c]) each.subscribe(() => { seen.push(each.getSnapshot().phase, each.getSnapshot().save) })
  for (const [from, to] of [['a', 'b'], ['c', 'd']] as const) {
    rename(from, to)
    diskAt(from).beforeRead = async () => { follow(from, to) }
  }
  a.edit('mine')
  await Promise.all([documents.flush('a'), c.sync()])
  await sleep(5)
  assert.deepEqual([diskAt('b').file?.text, a.getSnapshot().save, c.getSnapshot().text], ['mine', 'saved', 'text of c'])
  assert.deepEqual(seen.filter(each => each === 'missing' || each === 'conflict'), [])
})

/** What the next page starts with when this one goes away. */
const leftBy = (documents: OpenDocuments): [string, Unsaved][] => JSON.parse(JSON.stringify(documents.unsaved())) as [string, Unsaved][]

async function typed(disk: Disk, text: string): Promise<OpenDocuments> {
  const documents = new OpenDocuments(() => disk)
  const document = documents.retain('a.md')
  await document.sync()
  await sleep(1)
  document.edit(text)
  return documents
}

test('the next page saves what this one could not', async () => {
  const disk = new Disk('one')
  const left = leftBy(await typed(disk, 'one two'))
  const next = new OpenDocuments(() => disk)
  for (const [path, unsaved] of left) next.resume(path, unsaved)
  // Shown at once, without waiting for the disk.
  assert.equal(next.retain('a.md').getSnapshot().text, 'one two')
  await next.flush('a.md')
  assert.equal(disk.file?.text, 'one two')
  assert.deepEqual(next.unsaved(), [])
})

test('a file that is saved and shown nowhere does not stay open after it was resumed', async () => {
  const disk = new Disk('one')
  const next = new OpenDocuments(() => disk)
  for (const [path, unsaved] of leftBy(await typed(disk, 'one two'))) next.resume(path, unsaved)
  await sleep(1)
  assert.equal(disk.file?.text, 'one two')
  assert.equal(next.at('a.md'), undefined)
})

test('a note that got no file before the page went away gets it from the next one', async () => {
  const disk = new Disk()
  const documents = new OpenDocuments(() => disk)
  documents.begin('a.md')
  documents.at('a.md')?.edit('first words')
  const next = new OpenDocuments(() => disk)
  for (const [path, unsaved] of leftBy(documents)) next.resume(path, unsaved)
  await sleep(1)
  assert.equal(disk.file?.text, 'first words')
})

test('what got to the disk after all is no conflict with itself', async () => {
  const disk = new Disk('one')
  const left = leftBy(await typed(disk, 'one two'))
  disk.outside('one two')
  const next = new OpenDocuments(() => disk)
  for (const [path, unsaved] of left) next.resume(path, unsaved)
  await sleep(1)
  assert.equal(next.at('a.md'), undefined)
})

test('what somebody else wrote between two pages is not overwritten, and the user is asked', async () => {
  const disk = new Disk('one')
  const left = leftBy(await typed(disk, 'one two'))
  disk.outside('three')
  const next = new OpenDocuments(() => disk)
  for (const [path, unsaved] of left) next.resume(path, unsaved)
  await sleep(1)
  assert.equal(disk.file?.text, 'three')
  const document = next.retain('a.md')
  assert.deepEqual([document.getSnapshot().save, document.getSnapshot().text], ['conflict', 'one two'])
  // Still undecided when this page goes away, too.
  assert.equal(leftBy(next)[0]?.[1].text, 'one two')
  await document.keepMine()
  assert.equal(disk.file?.text, 'one two')
})

test('nothing is left for the next page where the last save gets there without this one', async () => {
  const disk = Object.assign(new Disk('one'), { outlasts: (text: string) => text.length < 10 })
  const documents = await typed(disk, 'one two')
  assert.deepEqual(documents.unsaved(), [])
  documents.at('a.md')?.edit('one two three')
  assert.equal(documents.unsaved().length, 1)
  documents.at('a.md')?.edit('one two')
  // A save that is under way has left without what was typed since.
  let arrive = (): void => {}
  disk.beforeWrite = () => new Promise<void>((resolve) => { arrive = resolve })
  documents.flushAll()
  documents.at('a.md')?.edit('one 2')
  assert.equal(documents.unsaved()[0]?.[1].text, 'one 2')
  arrive()
})
