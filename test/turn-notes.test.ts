/** What the page says at the end of a turn about the notes an agent worked on. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { noteDeeds, notesOf, type NoteDeed } from '../src/client/turn-notes.ts'
import type { Deed } from '../src/shared.ts'

const deed = (did: Deed, path: string, title = path, from?: string): NoteDeed => ({ call: '1', did, path, title, ...from === undefined ? {} : { from } })

type Match = Extract<typeof noteDeeds.match, (...args: never) => unknown>
type Event = Parameters<Match>[0]
const match = (type: string, data: object): unknown => (noteDeeds.match as Match)({ type, seq: 7, data } as unknown as Event)

test('a note is listed once, with everything that was done to it', () => {
  const notes = notesOf([deed('edited', '/a', 'Old'), deed('wrote', '/b'), deed('edited', '/a', 'New'), deed('question', '/a', 'New')])
  assert.deepEqual(notes, [
    { path: '/a', title: 'New', did: { edited: 2, question: 1 } },
    { path: '/b', title: '/b', did: { wrote: 1 } },
  ])
})

test('a note is listed where it is in the end, and a draft that did not last is not', () => {
  const [from, to] = ['/project/.dsh/notes/plan.md', '/library/plan.md']
  assert.deepEqual(notesOf([deed('wrote', from), deed('moved', to, 'Plan', from), deed('edited', to, 'Plan')]), [{ path: to, title: 'Plan', did: { wrote: 1, moved: 1, edited: 1 } }])
  assert.deepEqual(notesOf([deed('wrote', from), deed('moved', to, 'Plan', './.dsh/notes/plan.md')]).map(({ path }) => path), [to])
  assert.deepEqual(notesOf([deed('wrote', from), deed('trashed', '/project/.dsh/notes/.trash/plan.md', 'Plan', from)]), [])
})

test('a note from before the turn that was deleted, moved or brought back is listed', () => {
  const [path, trash, other] = ['/library/a.md', '/library/.trash/a.md', '/library/Archive/a.md']
  const did = (...deeds: NoteDeed[]): unknown => notesOf(deeds).map(({ path, did }) => [path, did])
  assert.deepEqual(did(deed('trashed', trash, 'A', path)), [[trash, { trashed: 1 }]])
  assert.deepEqual(did(deed('edited', path), deed('trashed', trash, 'A', path)), [[trash, { edited: 1, trashed: 1 }]])
  assert.deepEqual(did(deed('moved', other, 'A', path)), [[other, { moved: 1 }]])
  assert.deepEqual(did(deed('restored', path, 'A', trash)), [[path, { restored: 1 }]])
  // As if nothing had happened.
  assert.deepEqual(did(deed('trashed', trash, 'A', path), deed('restored', path, 'A', trash)), [])
  assert.deepEqual(did(deed('edited', path), deed('trashed', trash, 'A', path), deed('restored', path, 'A', trash)), [[path, { edited: 1 }]])
})

test('what is replaced in several places at once counts as often, and a folder is a row of its own', () => {
  assert.deepEqual(notesOf([{ ...deed('edited', '/a'), count: 5 }, deed('edited', '/a', ''), { ...deed('emptied', '/library/.trash/Old/b.md', 'Old'), count: 3 }]), [
    { path: '/a', title: '/a', did: { edited: 6 } },
    { path: '/library/.trash/Old/b.md', title: 'Old', did: { emptied: 3 } },
  ])
})

test('what agents do to their notes with dsh\'s own tools counts too', () => {
  const [path, other] = ['/project/.dsh/notes/plan.md', '/project/.dsh/notes/todo.md']
  const did = (meta: object): unknown => {
    const event = { type: 'tool/result', seq: 7, data: { message: { source: { callId: 'c1' } }, meta } }
    if (match('tool/result', event.data) === null) return undefined
    return notesOf((noteDeeds.start as unknown as (context: object, input: object) => NoteDeed[])({}, { event })).map(({ path, title, did }) => [path, title, did])
  }
  const diff = (path: string): object => ({ path, oldText: 'a', newText: 'b' })
  assert.deepEqual(did({ path, diffs: [diff(path), diff(path)] }), [[path, '', { edited: 2 }]])
  assert.deepEqual(did({ path, operation: 'create', diffs: [] }), [[path, '', { wrote: 1 }]])
  assert.deepEqual(did({ path, operation: 'update', diffs: [diff(path)] }), [[path, '', { rewrote: 1 }]])
  assert.deepEqual(did({ stopped: false, diffs: [diff(path), diff('/project/README.md'), diff(other)] }), [[path, '', { edited: 1 }], [other, '', { edited: 1 }]])
  for (const meta of [{ path: '/project/README.md', diffs: [diff('/project/README.md')] }, { path: '/project/README.md', operation: 'create', diffs: [] }, { path, diffs: 'none' }, { diffs: [null, {}] }]) assert.equal(did(meta), undefined)
})

test('calls count whether the agent or a program of its made them, once they have done something', () => {
  const meta = { did: 'edited', path: '/a', title: 'A' }
  assert.deepEqual(match('tool/result', { turn: 1, message: { source: { callId: 'c1' } }, meta }), { id: 'c1', role: 'start' })
  assert.deepEqual(match('tool/ptc-dispatch', { subCallId: 'c1:ptc:1', meta }), { id: 'c1:ptc:1', role: 'start' })
  for (const other of [undefined, null, 'text', { path: '/a' }, { ...meta, did: 'exploded' }, { ...meta, path: 3 }]) {
    assert.equal(match('tool/result', { message: { source: { callId: 'c1' } }, meta: other }), null)
  }
  assert.equal(match('turn/start', { turn: 1 }), null)
})
