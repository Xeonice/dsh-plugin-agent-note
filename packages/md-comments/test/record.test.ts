/** What the comments on a file look like on disk, and what is made of a record that somebody else has had in hand. */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { chmod, readFile, readdir, stat, symlink, writeFile } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { promisify } from 'node:util'
import { commentedBy, fileOf, readRecord, recordOf } from '../src/record.ts'
import type { Message, Thread } from '../src/threads.ts'
import { isUnsent } from '../src/threads.ts'
import { PLAN, QUOTE, code, texts, world } from './world.ts'

const user = (at: number, text: string): Message => ({ by: 'user', at, text })
const agent = (at: number, text: string): Message => ({ by: 'agent', at, text, session: 's', outcome: 'changed' })
const form = (...threads: readonly object[]): string => `{"form":1,"threads":[\n${threads.map(thread => JSON.stringify(thread)).join(',\n')}\n]}\n`
const thread = (id: string, ...messages: readonly Message[]): Thread => ({ id, messages })

describe('a record', () => {
  it('is a hidden file beside the Markdown, with a line for every comment', async () => {
    const { root, at, add, record } = await world()
    const ids = [await add('docs/plan.md', 'one', QUOTE), await add('docs/plan.md', 'two\nlines')]
    const lines = (await record('docs/plan.md')).split('\n')
    assert.deepEqual([lines[0], ...lines.slice(3)], ['{"form":1,"threads":[', ']}', ''])
    assert.deepEqual(lines.slice(1, 3).map(line => (JSON.parse(line.replace(/,$/, '')) as Thread).id), ids)
    assert.equal(JSON.parse(await record('docs/plan.md')).threads.length, 2)
    assert.deepEqual([(await readdir(root)).toSorted(), (await readdir(at('docs'))).toSorted()], [['docs'], ['.plan.md.comments', 'other.md', 'plan.md']])
    assert.equal(recordOf(`${root}/docs/plan.md`), `${root}/docs/.plan.md.comments`)
  })

  it('goes with the last comment', async () => {
    const { at, add, change, hasRecord } = await world()
    const id = await add('docs/plan.md', 'one')
    assert.deepEqual(await change('docs/plan.md', { kind: 'delete', id }), { threads: [], record: recordOf(at('docs/plan.md')) })
    assert.equal(hasRecord('docs/plan.md'), false)
  })

  it('keeps what another version has added, to a comment and beside them, also without any', async () => {
    const { at, change, record } = await world()
    const later = { ...thread('a1', { ...user(1, 'one'), mood: 'good' } as Message), color: 'red' }
    await writeFile(recordOf(at('docs/plan.md')), `{"form":1,"view":{"side":true},"threads":[${JSON.stringify(later)}]}`)
    await change('docs/plan.md', { kind: 'resolve', id: 'a1', resolved: true })
    assert.deepEqual(JSON.parse(await record('docs/plan.md')), { form: 1, view: { side: true }, threads: [{ ...later, resolved: true }] })
    await change('docs/plan.md', { kind: 'delete', id: 'a1' })
    assert.equal(await record('docs/plan.md'), '{"form":1,"view":{"side":true},"threads":[\n]}\n')
  })

  it('is not written when a change changes nothing', async () => {
    const { at, change, record } = await world()
    const given = `{"form":1,"threads":[${JSON.stringify(thread('a1', user(1, 'one')))}]}`
    await writeFile(recordOf(at('docs/plan.md')), given)
    await change('docs/plan.md', { kind: 'delete', id: 'gone' })
    await change('docs/plan.md', { kind: 'sent', session: 's', threads: [{ id: 'gone', at: 1, index: 0 }] })
    assert.equal(await record('docs/plan.md'), given)
  })

  it('can be read by whoever can read the file, until somebody decides otherwise', { skip: process.platform === 'win32' }, async () => {
    const { at, add } = await world()
    const [file, record] = [at('docs/plan.md'), recordOf(at('docs/plan.md'))]
    const modeAfterAdding = async (): Promise<number> => {
      await add('docs/plan.md', 'x')
      return (await stat(record)).mode & 0o777
    }
    await chmod(file, 0o600)
    assert.equal(await modeAfterAdding(), 0o600)
    await chmod(file, 0o644)
    assert.equal(await modeAfterAdding(), 0o600)
    await chmod(record, 0o640)
    assert.equal(await modeAfterAdding(), 0o640)
  })

  it('is not what a link leads to, which stays as it is and is copied nowhere', { skip: process.platform === 'win32' }, async () => {
    for (const secret of ['-----BEGIN KEY-----\nsecret\n', form(thread('a1', user(1, 'secret')))]) {
      const { base, at, add, read } = await world()
      await writeFile(`${base}/elsewhere`, secret)
      await symlink(`${base}/elsewhere`, recordOf(at('docs/plan.md')))
      assert.deepEqual((await read('docs/plan.md')).threads, [])
      await add('docs/plan.md', 'new')
      assert.deepEqual(texts(await read('docs/plan.md')), ['new'])
      assert.equal(await readFile(`${base}/elsewhere`, 'utf8'), secret)
      for (const name of await readdir(at('docs'))) assert.doesNotMatch(await readFile(at(`docs/${name}`), 'utf8'), /secret/, name)
    }
  })

  it('is told from other files by its name', () => {
    for (const [record, file] of [['/w/.plan.md.comments', '/w/plan.md'], ['/w/.a b.MARKDOWN.comments', '/w/a b.MARKDOWN'], ['/w/._index.md.comments', '/w/_index.md'], ['/w/.a\nb.md.comments', '/w/a\nb.md']] as const) assert.equal(fileOf(record), file)
    for (const path of ['/w/plan.md', '/w/plan.md.comments', '/w/.plan.txt.comments', '/w/.md.comments', '/w/._.plan.md.comments', '/w/.plan.md.json', '/w/.plan.md.comments/x']) assert.equal(fileOf(path), undefined, path)
    assert.deepEqual(['/w/.plan.md.json', '/w/.plan.md.comments', '/w/._plan.md.comments', '/w/._.plan.md.comments', '/w/.package.json'].map(commentedBy), ['/w/plan.md', '/w/plan.md', undefined, undefined, undefined])
  })

  it('is there for a file whose name leaves no room for more than that of the record', async () => {
    const { at, write, add, read } = await world()
    const [long, longest] = ['x', 'y'].map((sign, index) => `docs/${sign.repeat(242 + index * 10)}.md`) as [string, string]
    for (const path of [long, longest]) await write(path, PLAN)
    await add(long, 'one', QUOTE)
    await add(long, 'two')
    assert.deepEqual(texts(await read(long)), ['one', 'two'])
    // Beside this one there is no room for any.
    assert.deepEqual((await read(longest)).threads, [])
    await assert.rejects(add(longest, 'one'), code('FS_IO_ERROR'))
    assert.deepEqual((await readdir(at('docs'))).filter(name => name.startsWith('.')), [`.${'x'.repeat(242)}.md.comments`])
  })

  it('is not taken from the second file macOS makes where a disk cannot keep all it knows', async () => {
    const { at, sh, add, read } = await world()
    await add('docs/plan.md', 'on the plan', QUOTE)
    await writeFile(at('docs/._.plan.md.comments'), Buffer.from([0, 5, 22, 7, 0, 2, 0, 0]))
    await sh('mv docs/plan.md docs/release.md; echo more >> docs/release.md')
    assert.deepEqual(texts(await read('docs/release.md')), ['on the plan'])
    assert.equal(existsSync(at('docs/._.plan.md.comments')), true)
  })
})

describe('a record of a later version', () => {
  const later = `{"form":2,"threads":[${JSON.stringify(thread('a1', user(1, 'one')))}],"more":[1]}`

  it('is shown and left alone', async () => {
    const { at, read, change, comments, record } = await world()
    await writeFile(recordOf(at('docs/plan.md')), later)
    assert.deepEqual(await read('docs/plan.md'), { threads: [thread('a1', user(1, 'one'))], record: recordOf(at('docs/plan.md')), isNewer: true })
    for (const value of [{ kind: 'add', text: 'two' }, { kind: 'delete', id: 'a1' }, { kind: 'resolve', id: 'a1', resolved: true }, { kind: 'attach', from: at('docs/x.md') }, { kind: 'refuse', from: at('docs/x.md') }] as const) {
      await assert.rejects(change('docs/plan.md', value), code('NEWER_FORM'), value.kind)
    }
    await assert.rejects(comments.answer(at('docs/plan.md'), 'a1', { text: 'done', session: 's' }, []), code('NEWER_FORM'))
    assert.equal(await record('docs/plan.md'), later)
  })

  it('is told by its form, whatever the rest of it looks like', async () => {
    const { at, read, change, record } = await world()
    const pretty = JSON.stringify({ form: 2, threads: [thread('a1', user(1, 'one'))] }, null, 2)
    for (const text of ['{"form":2,"threads":{"a1":{}}}', '{"form":2,"comments":[]}', `<<<<<<< HEAD\n${pretty}\n=======\n${pretty.replace('one', 'two')}\n>>>>>>> theirs\n`, '{"form":2,"threads":{\n"a1":{}\n']) {
      await writeFile(recordOf(at('docs/plan.md')), text)
      assert.equal((await read('docs/plan.md')).isNewer, true, text)
      await assert.rejects(change('docs/plan.md', { kind: 'add', text: 'x' }), code('NEWER_FORM'), text)
      assert.equal(await record('docs/plan.md'), text)
    }
  })

  it('neither follows a file nor is it asked about', async () => {
    const { at, sh, add, read, record, change } = await world()
    await add('docs/plan.md', 'known by its number', QUOTE)
    await writeFile(recordOf(at('docs/plan.md')), later)
    await sh('mv docs/plan.md docs/release.md')
    assert.deepEqual(await read('docs/release.md'), { threads: [], record: recordOf(at('docs/release.md')) })
    await assert.rejects(change('docs/release.md', { kind: 'attach', from: at('docs/plan.md') }), code('NO_STRAY'))
    assert.equal(await record('docs/plan.md'), later)
  })
})

describe('a record git could not merge', () => {
  /** Both sides go on from the same two comments. */
  const merged = async (mine: (threads: readonly Thread[]) => readonly Thread[], theirs: (threads: readonly Thread[]) => readonly Thread[], start: readonly Thread[]) => {
    const project = await world()
    const put = (threads: readonly Thread[]) => writeFile(recordOf(project.at('docs/plan.md')), form(...threads))
    await put(start)
    await project.sh('git init -q -b main; git add -A; git commit -qm start; git checkout -qb theirs')
    await put(theirs(start))
    await project.sh('git commit -qam theirs; git checkout -q main')
    await put(mine(start))
    await project.sh('git commit -qam mine; git merge -q --no-edit theirs || true')
    return project
  }

  it('has the comments of both sides, and the next change writes it clean', async () => {
    const start = [thread('a1', user(1, 'one'))]
    const { at, read, change, record, warnings } = await merged(all => [...all, thread('m1', user(2, 'mine'))], all => [...all, thread('t1', user(3, 'theirs'))], start)
    assert.match(await record('docs/plan.md'), /^<{7} /m)
    assert.deepEqual(texts(await read('docs/plan.md')), ['one', 'mine', 'theirs'])
    await change('docs/plan.md', { kind: 'add', text: 'after' })
    const text = await record('docs/plan.md')
    assert.deepEqual(texts(JSON.parse(text) as { threads: Thread[] }), ['one', 'mine', 'theirs', 'after'])
    assert.deepEqual([(await readdir(at('docs'))).length, warnings], [3, []], 'nothing was put aside')
  })

  it('has one comment with the messages of both in order of time, closed if either side has closed it', async () => {
    const start = [thread('a1', user(1, 'one'))]
    const { read } = await merged(
      ([first]) => [{ ...first!, messages: [...first!.messages, user(5, 'mine')] }],
      ([first]) => [{ ...first!, messages: [...first!.messages, user(3, 'theirs')], resolved: true }], start)
    assert.deepEqual((await read('docs/plan.md')).threads, [{ ...thread('a1', user(1, 'one'), user(3, 'theirs'), user(5, 'mine')), resolved: true }])
  })

  it('does not count as sent what was written on one side while the other was answered', async () => {
    const start = [{ ...thread('a1', user(1, 'one')), sent: { session: 's', messages: 1 } }]
    const { read } = await merged(
      ([first]) => [{ ...first!, messages: [...first!.messages, user(2, 'wait, not that one')] }],
      ([first]) => [{ ...first!, messages: [...first!.messages, agent(3, 'done')], sent: { session: 's2', messages: 2 } }], start)
    const [joined] = (await read('docs/plan.md')).threads
    assert.deepEqual(joined!.messages.map(({ text }) => text), ['one', 'wait, not that one', 'done'])
    assert.deepEqual([joined!.sent, isUnsent(joined!)], [{ session: 's2', messages: 1 }, true])
  })

  it('keeps the order of an answer that was put before what the agent had not seen', async () => {
    const start = [{ ...thread('a1', user(1, 'one'), agent(9, 'done'), user(4, 'and that')), sent: { session: 's', messages: 2 } }, thread('b1', user(1, 'other'))]
    const { read } = await merged(([first, other]) => [first!, { ...other!, resolved: true }], ([first, other]) => [{ ...first!, resolved: true }, other!], start)
    const { threads } = await read('docs/plan.md')
    assert.deepEqual(threads.map(({ id, resolved, sent, messages }) => [id, resolved, sent?.messages, messages.map(({ at }) => at)]), [['a1', true, 2, [1, 9, 4]], ['b1', true, undefined, [1]]])
  })

  it('is read with the common ancestor in it, and with the line ends of Windows', async () => {
    const { at, read } = await world()
    const [one, mine, theirs] = [thread('a1', user(1, 'one')), thread('m1', user(2, 'mine')), thread('t1', user(3, 'theirs'))].map(item => JSON.stringify(item))
    for (const end of ['\n', '\r\n']) {
      await writeFile(recordOf(at('docs/plan.md')), ['{"form":1,"view":1,"threads":[', '<<<<<<< HEAD', `${one},`, mine, '||||||| 1234567', one, '=======', `${one},`, theirs, '>>>>>>> theirs', ']}', ''].join(end))
      assert.deepEqual(texts(await read('docs/plan.md')), ['one', 'mine', 'theirs'])
      const { rest, isDamaged } = await readRecord(at('docs/plan.md'))
      assert.deepEqual([rest, isDamaged], [{ view: 1 }, false])
    }
  })

  it('is not merged when either side is from a later version', async () => {
    const { at, change } = await world()
    await writeFile(recordOf(at('docs/plan.md')), ['<<<<<<< HEAD', '{"form":1,"threads":[', '=======', '{"form":2,"threads":[', '>>>>>>> theirs', JSON.stringify(thread('a1', user(1, 'one'))), ']}'].join('\n'))
    await assert.rejects(change('docs/plan.md', { kind: 'add', text: 'two' }), code('NEWER_FORM'))
  })
})

describe('a damaged record', () => {
  const asideOf = async (directory: string): Promise<string[]> => (await readdir(directory)).filter(name => /^\.plan\.md\.comments\.damaged-\d+$/.test(name))

  for (const [name, text] of [['with nothing readable', 'not a record\n'], ['that is something else', '["a","b"]'], ['with comments in another shape', '{"threads":{"a1":{}}}'], ['with comments that make no sense', '{"form":1,"threads":[{"id":1,"messages":[]}]}']] as const) {
    it(`${name} has no comments, and is put aside before the first change`, async () => {
      const { at, read, add } = await world()
      const record = recordOf(at('docs/plan.md'))
      await writeFile(record, text)
      assert.deepEqual((await read('docs/plan.md')).threads, [])
      assert.deepEqual([await readFile(record, 'utf8'), await asideOf(at('docs'))], [text, []], 'reading changes nothing')
      await add('docs/plan.md', 'new')
      const [aside, ...others] = await asideOf(at('docs'))
      assert.deepEqual([await readFile(at(`docs/${aside}`), 'utf8'), others], [text, []])
      assert.deepEqual(texts(await read('docs/plan.md')), ['new'])
      await add('docs/plan.md', 'another')
      assert.equal((await asideOf(at('docs'))).length, 1)
    })
  }

  it('that was cut off keeps the comments that are whole, and all of it aside', async () => {
    const { at, add, read, record } = await world()
    await add('docs/plan.md', 'whole', QUOTE)
    await add('docs/plan.md', 'cut off')
    const cut = (await record('docs/plan.md')).slice(0, -25)
    await writeFile(recordOf(at('docs/plan.md')), cut)
    assert.deepEqual(texts(await read('docs/plan.md')), ['whole'])
    await add('docs/plan.md', 'new')
    assert.deepEqual(texts(await read('docs/plan.md')), ['whole', 'new'])
    assert.equal(await readFile(at(`docs/${(await asideOf(at('docs')))[0]}`), 'utf8'), cut)
  })

  it('of which one message makes no sense is put aside too', async () => {
    const { at, add } = await world()
    const text = form({ id: 'a1', messages: [user(1, 'whole'), { by: 'somebody else', at: 2, text: 'also said' }] })
    await writeFile(recordOf(at('docs/plan.md')), text)
    await add('docs/plan.md', 'new')
    assert.equal(await readFile(at(`docs/${(await asideOf(at('docs')))[0]}`), 'utf8'), text)
  })

  it('is still there when the disk is full', { skip: process.platform === 'win32' }, async () => {
    const { at, read } = await world()
    await writeFile(recordOf(at('docs/plan.md')), `${form(thread('a1', user(1, 'whole'))).slice(0, -4)},\n{"id":"b1","mess`)
    const write = `
      import { readRecord, writeRecord } from ${JSON.stringify(import.meta.resolve('../src/record.ts'))}
      const [file] = process.argv.slice(1)
      const kept = await readRecord(file)
      await writeRecord(file, kept, [...kept.threads, { id: 'c1', messages: [{ by: 'user', at: 2, text: 'new' }] }])`
    // No process may make a file with anything in it.
    await assert.rejects(promisify(execFile)('/bin/bash', ['-c', 'ulimit -f 0; exec "$0" --input-type=module -e "$1" "$2"', process.execPath, write, at('docs/plan.md')]))
    assert.deepEqual(texts(await read('docs/plan.md')), ['whole'])
  })

  it('that is empty is none', async () => {
    const { at, add, read } = await world()
    await writeFile(recordOf(at('docs/plan.md')), '\n')
    await add('docs/plan.md', 'new')
    assert.deepEqual([texts(await read('docs/plan.md')), await asideOf(at('docs'))], [['new'], []])
  })

  it('does not keep comments of other files from being found', async () => {
    const { at, sh, add, read } = await world({ 'docs/plan.md': PLAN, 'docs/twin.md': PLAN })
    await add('docs/plan.md', 'on the plan', QUOTE)
    await writeFile(at('docs/.gone.md.comments'), 'not a record')
    await sh('rm docs/plan.md')
    assert.equal((await read('docs/twin.md')).stray?.name, 'docs/plan.md')
  })
})

describe('the comments of a note', () => {
  const margin = { form: 1, session: 's', before: 'x', threads: [thread('a1', user(1, 'from the notes'))] }

  it('count for a file that has come here with them, and become its record with the first change', async () => {
    const { at, read, change, record } = await world()
    const json = at('docs/.plan.md.json')
    await writeFile(json, JSON.stringify(margin))
    assert.deepEqual(texts(await read('docs/plan.md')), ['from the notes'])
    assert.equal(JSON.parse(await readFile(json, 'utf8')).before, 'x')
    await change('docs/plan.md', { kind: 'add', text: 'new' })
    assert.deepEqual([existsSync(json), Object.keys(JSON.parse(await record('docs/plan.md')))], [false, ['form', 'threads']])
    assert.deepEqual(texts(await read('docs/plan.md')), ['from the notes', 'new'])
  })

  it('do not count beside a record', async () => {
    const { at, add, read } = await world()
    await add('docs/plan.md', 'its own')
    await writeFile(at('docs/.plan.md.json'), JSON.stringify(margin))
    await add('docs/plan.md', 'another')
    assert.deepEqual([texts(await read('docs/plan.md')), existsSync(at('docs/.plan.md.json'))], [['its own', 'another'], true])
  })

  it('follow the file as others do', async () => {
    const { at, sh, read } = await world()
    await writeFile(at('docs/.plan.md.json'), JSON.stringify(margin))
    await read('docs/plan.md')
    await sh('mv docs/plan.md docs/release.md')
    assert.deepEqual(texts(await read('docs/release.md')), ['from the notes'])
    assert.equal(existsSync(at('docs/.plan.md.json')), false)
  })

  it('are not what any other file of that name has', async () => {
    const { at, sh, read, add } = await world()
    const json = at('docs/.plan.md.json')
    for (const text of ['{"threads":[]}', '{"threads":[{"id":1}]}', '{"name":"plan","threads":4}', '[1]', 'not json', '']) {
      await writeFile(json, text)
      assert.deepEqual((await read('docs/plan.md')).threads, [])
      const id = await add('docs/plan.md', 'new')
      assert.equal(await readFile(json, 'utf8'), text)
      await sh('rm docs/.plan.md.comments')
      assert.equal(typeof id, 'string')
    }
  })
})
