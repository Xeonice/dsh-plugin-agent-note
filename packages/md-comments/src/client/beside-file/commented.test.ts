/** What the page knows of the comments on a file: when it asks for them, whose answer counts, and what is there again after a reload. */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { sessionFileAddress } from '@deepseek-ai/dsh-util-workspace-path'
import type { Anchor } from '../../../../md-editor/src/shared-with-plugins/both/passages.ts'
import { CommentedFiles, takesComments, type CommentedFile, type Surroundings } from './commented.ts'
import { takesKeyboard } from '../../shared-with-plugins/client/fields.ts'
import type { FileChange, FileComments } from '../../both/contract.ts'
import type { Thread } from '../../shared-with-plugins/both/threads.ts'

const ADDRESS = sessionFileAddress('s1', 'docs/plan.md')
const RECORD = '/w/docs/.plan.md.comments'
const passage: Anchor = { exact: 'x', prefix: '', suffix: '', at: 0 }
const thread = (id: string): Thread => ({ id, messages: [{ by: 'user', at: 1, text: id }] })
const answer = (...ids: string[]): FileComments => ({ threads: ids.map(thread), record: RECORD })
const ids = (file: CommentedFile): string[] | undefined => file.getSnapshot().now?.threads.map(({ id }) => id)
const settled = (): Promise<void> => new Promise((resolve) => { setImmediate(resolve) })

/** What the browser keeps for a tab, which is there after a reload. */
const stored = new Map<string, string>()
Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => { stored.set(key, value) } } })
beforeEach(() => { stored.clear() })

interface Asked { readonly what: string; readonly file: string; readonly answer: (comments: FileComments & { id?: string }) => void; readonly fail: (error?: unknown) => void }

/** A page whose Host answers when the test says so, with what dsh hears of files. */
function page() {
  const asked: Asked[] = []
  const ask = (what: string, { session, path }: { session: string; path: string }) => new Promise<FileComments>((resolve, reject) => {
    asked.push({ what, file: `${session} ${path}`, answer: resolve, fail: (error = new Error('offline')) => { reject(error) } })
  })
  const heard = new Map<string, { status: 'loading' | 'live' | 'failed'; value: unknown }>()
  const listeners = new Map<string, Set<() => void>>()
  const writing = new Set<string>()
  const around: Surroundings = {
    api: { read: file => ask('read', file), change: (file, change: FileChange) => ask(change.kind, file) },
    sourceOf: address => ({
      getSnapshot: () => heard.get(address) ?? { status: 'loading', value: undefined },
      subscribe: (listener) => {
        const all = listeners.get(address) ?? new Set()
        listeners.set(address, all.add(listener))
        return () => { all.delete(listener) }
      },
    }),
    isWriting: address => writing.has(address),
  }
  const record = sessionFileAddress('s1', RECORD)
  return {
    asked, writing, files: new CommentedFiles(around), reload: () => new CommentedFiles(around),
    /** @param version - of the record; undefined when it is not there. */
    hear: (version: string | undefined) => {
      heard.set(record, version === undefined ? { status: 'failed', value: undefined } : { status: 'live', value: { version } })
      for (const listener of [...listeners.get(record) ?? []]) listener()
    },
    isWatched: () => (listeners.get(record)?.size ?? 0) > 0,
  }
}

test('the Host is asked for a file when it is opened, and after each save, but not before the file is there', async () => {
  const { asked, files } = page()
  const file = files.at(ADDRESS)
  const leave = file.follow()
  file.look(undefined)
  assert.equal(asked.length, 0)
  file.look('1')
  file.look('1')
  assert.deepEqual(asked.map(({ what, file }) => [what, file]), [['read', 's1 docs/plan.md']])
  file.look('2')
  assert.equal(asked.length, 2)
  leave()
  // Others may have done something to it while it was not shown.
  file.follow()
  file.look('2')
  assert.equal(asked.length, 3)
})

test('the button and the column of a file go by the same, and other files have their own', async () => {
  const { asked, files } = page()
  const [one, same, other] = [files.at(ADDRESS), files.at(ADDRESS), files.at(sessionFileAddress('s2', 'docs/plan.md'))]
  assert.equal(one, same)
  assert.notEqual(one, other)
  one.look('1')
  asked[0]!.answer(answer('a'))
  await settled()
  assert.deepEqual([ids(same), ids(other)], [['a'], undefined])
})

test('what others write is seen, also when there were no comments before, and only while the file is shown', async () => {
  const { asked, files, hear, isWatched } = page()
  const file = files.at(ADDRESS)
  const [leave, leaveToo] = [file.follow(), file.follow()]
  file.look('1')
  asked[0]!.answer(answer())
  await settled()
  assert.equal(isWatched(), true)
  hear(undefined)
  asked[1]!.answer(answer())
  hear('1')
  asked[2]!.answer(answer('a'))
  await settled()
  assert.deepEqual(ids(file), ['a'])
  hear('1')
  assert.equal(asked.length, 3, 'nothing is new')
  hear('2')
  asked[3]!.answer(answer('a', 'b'))
  await settled()
  assert.deepEqual(ids(file), ['a', 'b'])
  leave()
  assert.equal(isWatched(), true, 'the other place still shows it')
  leaveToo()
  assert.equal(isWatched(), false)
})

test('a look that failed is repeated when dsh is back, and leaves what was known', async () => {
  const { asked, files, hear } = page()
  const file = files.at(ADDRESS)
  file.follow()
  file.look('1')
  asked[0]!.answer(answer('a'))
  await settled()
  hear('1')
  asked[1]!.fail()
  await settled()
  assert.deepEqual(ids(file), ['a'])
  hear('1')
  asked[2]!.answer(answer('a', 'b'))
  await settled()
  assert.deepEqual([ids(file), file.getSnapshot().failure], [['a', 'b'], undefined])
})

test('an answer that was asked for before a change does not undo what the change has shown', async () => {
  const { asked, files } = page()
  const file = files.at(ADDRESS)
  void file.refresh()
  const added = file.change({ kind: 'add', text: 'new' })
  asked[1]!.answer({ ...answer('new'), id: 'new' })
  await added
  asked[0]!.answer(answer())
  await settled()
  assert.deepEqual(file.getSnapshot().now, answer('new'))
})

test('a change that fails says so, and the page asks what there is now', async () => {
  const { asked, files } = page()
  const file = files.at(ADDRESS)
  const change = file.change({ kind: 'delete', id: 'a' })
  asked[0]!.fail()
  await assert.rejects(change, /offline/)
  assert.equal(asked[1]!.what, 'read')
  asked[1]!.answer(answer('a'))
  await settled()
  assert.deepEqual(ids(file), ['a'])
})

test('a note and a file outside the workspace have no button, and any other failure can be read', async () => {
  for (const [code, takes] of [['A_NOTE', false], ['OUTSIDE', false], ['FS_PERMISSION_DENIED', true], [undefined, true]] as const) {
    const { asked, files } = page()
    const file = files.at(ADDRESS)
    assert.equal(takesComments(file.getSnapshot()), false, 'nothing is known yet')
    file.look('1')
    asked[0]!.fail(Object.assign(new Error('no'), { code }))
    await settled()
    assert.equal(takesComments(file.getSnapshot()), takes, code)
  }
})

test('a comment that is being written stays when the user selects something else, and one that is not makes room', () => {
  const { files, writing } = page()
  const file = files.at(ADDRESS)
  assert.equal(file.begin({ passage }), true)
  assert.deepEqual([file.getSnapshot().isOpen, file.getSnapshot().draft], [true, { passage }])
  const next = { ...passage, exact: 'y' }
  assert.equal(file.begin({ passage: next }), true)
  writing.add(ADDRESS)
  const before = file.getSnapshot().draft
  assert.equal(file.begin({ passage }), false)
  assert.deepEqual(file.getSnapshot().draft, { passage: next })
  assert.notEqual(file.getSnapshot().draft, before, 'the user is taken back to the field')
  file.draft(undefined)
  writing.delete(ADDRESS)
  assert.equal(file.begin({}), true)
})

test('closing keeps a comment with words in it, and a reload brings back what was beside the file', () => {
  const { files, writing, reload } = page()
  const file = files.at(ADDRESS)
  file.begin({ passage })
  assert.deepEqual([reload().at(ADDRESS).getSnapshot().isOpen, reload().at(ADDRESS).getSnapshot().draft], [true, { passage }])
  assert.deepEqual([reload().at(ADDRESS), file].map(file => takesKeyboard(file.getSnapshot().draft)), [false, true], 'only the click is a reason to type there')
  file.close()
  assert.equal(file.getSnapshot().draft, undefined, 'it was only a click')
  file.begin({ passage })
  writing.add(ADDRESS)
  file.close()
  assert.deepEqual([reload().at(ADDRESS).getSnapshot().isOpen, reload().at(ADDRESS).getSnapshot().draft], [false, { passage }])
  file.open()
  assert.deepEqual(file.getSnapshot().draft, { passage })
  assert.equal(reload().at(sessionFileAddress('s1', 'docs/other.md')).getSnapshot().isOpen, false)
  file.resume()
  assert.deepEqual([file.getSnapshot().isOpen, file.getSnapshot().draft, takesKeyboard(file.getSnapshot().draft)], [true, { passage }, true])
})

test('an answer that says nothing new gives nobody a reason to tell the Host something again', async () => {
  const { asked, files } = page()
  const file = files.at(ADDRESS)
  file.look('1')
  asked[0]!.answer(answer('a'))
  await settled()
  const { now } = file.getSnapshot()
  // A folder that cannot be written: what the page tells the Host is refused, and the page asks what there is.
  const place = file.change({ kind: 'place', passages: { a: passage } })
  asked[1]!.fail()
  await assert.rejects(place)
  asked[2]!.answer(answer('a'))
  await settled()
  assert.equal(file.getSnapshot().now, now)
})

test('what an agent has written while a change was under way is shown', async () => {
  const { asked, files } = page()
  const file = files.at(ADDRESS)
  const change = file.change({ kind: 'resolve', id: 'a', resolved: true })
  void file.refresh()
  asked[1]!.answer(answer('a', 'from the agent'))
  asked[0]!.answer(answer('a'))
  await change
  await settled()
  assert.deepEqual(asked.map(({ what }) => what), ['resolve', 'read', 'read'])
  asked[2]!.answer(answer('a', 'from the agent'))
  await settled()
  assert.deepEqual(ids(file), ['a', 'from the agent'])
})

test('of two changes the later one counts, whichever is answered first', async () => {
  const { asked, files } = page()
  const file = files.at(ADDRESS)
  const [one, two] = [file.change({ kind: 'add', text: 'a' }), file.change({ kind: 'add', text: 'b' })]
  asked[1]!.answer(answer('a', 'b'))
  await two
  asked[0]!.answer(answer('a'))
  await one
  assert.deepEqual(ids(file), ['a', 'b'])
})

test('the same change is asked for once while it is under way, and again after that', async () => {
  const { asked, files } = page()
  const file = files.at(ADDRESS)
  const reply = { kind: 'reply', id: 'a', text: 'Yes' } as const
  const [one, two] = [file.change(reply), file.change({ ...reply })]
  assert.equal(asked.length, 1)
  void file.change({ ...reply, text: 'No' })
  assert.equal(asked.length, 2)
  asked[0]!.answer(answer('a'))
  await Promise.all([one, two])
  const again = file.change(reply)
  assert.equal(asked.filter(({ what }) => what === 'reply').length, 3)
  asked.at(-1)!.fail()
  await assert.rejects(again)
})

test('a file that was gone and is back is asked about, also when it says what it said before', async () => {
  const { asked, files } = page()
  const file = files.at(ADDRESS)
  file.look('1')
  file.look(undefined)
  assert.equal(asked.length, 1)
  file.look('1')
  assert.equal(asked.length, 2)
})
