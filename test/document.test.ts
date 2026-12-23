import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { NoteConflictError, NoteDocument, NoteDocuments, type NoteIo, type NoteSnapshot } from '../src/client/document.ts'

/** A file with the Host's compare-and-swap rule; `outside` is a change made by anyone else. */
class Disk implements NoteIo {
  file: NoteSnapshot | undefined
  writes = 0
  /** Awaited before each save, to hold it in flight or make it fail. */
  beforeWrite: (() => Promise<void>) | undefined
  #revision = 0

  constructor(text?: string) { if (text !== undefined) this.outside(text) }

  outside(text: string | undefined): void {
    this.file = text === undefined ? undefined : { text, version: `v${++this.#revision}` }
  }

  async read(): Promise<NoteSnapshot | undefined> { return this.file }

  async write(text: string, version: string | undefined): Promise<string | undefined> {
    this.writes += 1
    await this.beforeWrite?.()
    if (this.file?.version !== version) return undefined
    this.outside(text)
    return this.file?.version
  }
}

const NEVER = 60_000

async function open(disk: Disk, autosaveMs = NEVER): Promise<NoteDocument> {
  const document = new NoteDocument(disk, autosaveMs)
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
  await assert.rejects(document.flush(), NoteConflictError)
  assert.equal(document.getSnapshot().save, 'conflict')
  assert.equal(disk.file?.text, 'theirs')
  // Still unresolved: more typing must not turn into a save.
  document.edit('mine again')
  await assert.rejects(document.flush(), NoteConflictError)
  assert.equal(disk.file?.text, 'theirs')
})

test('a conflict resolves to either side', async () => {
  for (const [resolve, expected] of [
    [(document: NoteDocument) => document.keepMine(), 'mine'],
    [(document: NoteDocument) => document.takeTheirs(), 'theirs'],
  ] as const) {
    const disk = new Disk('a')
    const document = await open(disk)
    document.edit('mine')
    disk.outside('theirs')
    await assert.rejects(document.flush(), NoteConflictError)
    await resolve(document)
    assert.equal(document.getSnapshot().text, expected)
    assert.equal(document.getSnapshot().save, 'saved')
    assert.equal(disk.file?.text, expected)
  }
})

test('keeping my text recreates a note deleted meanwhile', async () => {
  const disk = new Disk('a')
  const document = await open(disk)
  document.edit('mine')
  disk.outside(undefined)
  await assert.rejects(document.flush(), NoteConflictError)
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
  assert.deepEqual(document.getSnapshot(), { phase: 'ready', text: 'mine', save: 'failed', error: 'offline' })
  disk.beforeWrite = undefined
  await document.flush()
  assert.equal(disk.file?.text, 'mine')
})

test('the editor and the review panel share one document', async () => {
  const disk = new Disk('a')
  const documents = new NoteDocuments(() => disk)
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
  const documents = new NoteDocuments(() => disk)
  const document = documents.retain('/notes/plan.md')
  await sleep(0)
  document.edit('mine')
  disk.outside('theirs')
  documents.release('/notes/plan.md')
  await sleep(5)
  assert.equal(documents.retain('/notes/plan.md'), document)
  assert.equal(document.getSnapshot().text, 'mine')
  await document.keepMine()
  documents.release('/notes/plan.md')
  await sleep(5)
  assert.notEqual(documents.retain('/notes/plan.md'), document)
  assert.equal(disk.file?.text, 'mine')
})

test('a new note gets a file with its first text, and leaves nothing behind without any', async () => {
  const disk = new Disk()
  const documents = new NoteDocuments(() => disk)
  documents.begin('/notes/new.md')
  documents.retain('/notes/new.md')
  await documents.flush('/notes/new.md')
  documents.syncAll()
  await sleep(0)
  documents.release('/notes/new.md')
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
  await assert.rejects(document.flush(), NoteConflictError)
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
  const documents = new NoteDocuments(() => disk)
  const document = documents.retain('n')
  await document.flush()
  await sleep(1)
  disk.beforeWrite = () => Promise.reject(new Error('offline'))
  document.edit('mine')
  documents.release('n')
  await sleep(5)
  disk.beforeWrite = undefined
  documents.syncAll()
  await sleep(5)
  assert.equal(disk.file?.text, 'mine')
  assert.notEqual(documents.retain('n'), document)
})
