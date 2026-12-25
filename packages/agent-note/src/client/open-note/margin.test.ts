/** A late answer of the Host does not undo what the user has just done beside a note. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Anchor } from '../../../../md-editor/src/shared-with-plugins/both/passages.ts'
import type { MarginChange, MarginNow, Message, Thread } from '../../both/contract.ts'
import { NoteMargin } from './margin.ts'

const passage: Anchor = { exact: 'x', prefix: '', suffix: '', at: 0 }
const user: Message = { by: 'user', at: 0, text: 'a comment' }
const thread = (id: string, more: Partial<Thread> = {}): Thread => ({ id, passage, messages: [user], ...more })

/** A Host whose answers come when the test says so. */
function host() {
  type Answer = MarginNow & { id?: string }
  const asked: { what: string; answer: (margin: Answer) => void; fail: () => void }[] = []
  const ask = (what: string) => new Promise<Answer>((resolve, reject) => { asked.push({ what, answer: resolve, fail: () => { reject(new Error('offline')) } }) })
  return { asked, api: { margin: () => ask('read'), changeMargin: (_path: string, { kind }: MarginChange) => ask(kind) } }
}

const settled = (): Promise<void> => new Promise((resolve) => { setImmediate(resolve) })
const ids = (margin: NoteMargin): string[] | undefined => margin.getSnapshot()?.threads.map(({ id }) => id)

test('a margin is still there while the page asks for it at the place its note has gone to', async () => {
  const { asked, api } = host()
  const margin = new NoteMargin(api, 'Work/a.md', { threads: [thread('a')], session: 's' })
  void margin.refresh()
  assert.deepEqual([ids(margin), margin.getSnapshot()?.session], [['a'], 's'])
  asked[0]!.answer({ threads: [thread('b')] })
  await settled()
  assert.deepEqual(ids(margin), ['b'])
})

test('an answer that was asked for before a change does not undo what the change has shown', async () => {
  const { asked, api } = host()
  const margin = new NoteMargin(api, 'a.md')
  void margin.refresh()
  const added = margin.change({ kind: 'add', text: 'new' })
  asked[1]!.answer({ id: 'n', threads: [thread('n')] })
  assert.equal(await added, 'n')
  asked[0]!.answer({ threads: [] })
  await settled()
  assert.deepEqual(ids(margin), ['n'])
})

test('of two answers the one asked for last counts, in whichever order they come', async () => {
  const { asked, api } = host()
  const margin = new NoteMargin(api, 'a.md')
  void margin.refresh()
  void margin.refresh()
  asked[1]!.answer({ threads: [thread('new')] })
  await settled()
  asked[0]!.answer({ threads: [thread('old')] })
  await settled()
  assert.deepEqual(ids(margin), ['new'])
})

test('a change that fails says so, and the page asks what there is now', async () => {
  const { asked, api } = host()
  const margin = new NoteMargin(api, 'a.md')
  const change = margin.change({ kind: 'delete', id: 'a' })
  asked[0]!.fail()
  await assert.rejects(change, /offline/)
  assert.equal(asked[1]!.what, 'read')
  asked[1]!.answer({ threads: [thread('a')] })
  await settled()
  assert.deepEqual(ids(margin), ['a'])
  void margin.refresh()
  asked[2]!.fail()
  await settled()
  assert.deepEqual(ids(margin), ['a'], 'reading again and failing leaves what is there')
})
