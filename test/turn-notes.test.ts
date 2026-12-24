/** What the page says at the end of a turn about the notes an agent worked on. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { noteDeeds, notesOf, type NoteDeed } from '../src/client/turn-notes.ts'
import type { Deed } from '../src/shared.ts'

const deed = (did: Deed, path: string, title = path, from?: string): NoteDeed => ({ call: '1', did, path, title, ...from === undefined ? {} : { from } })

type Match = Extract<typeof noteDeeds.match, (...args: never) => unknown>
type Event = Parameters<Match>[0]
const match = (type: string, data: object): unknown => (noteDeeds.match as Match)({ type, seq: 7, data } as unknown as Event)
type State = { readonly deeds: readonly NoteDeed[] }
const start = (event: object): State => (noteDeeds.start as unknown as (context: object, input: object) => State)({}, { event })
const update = (state: State, event: object): State => (noteDeeds.update as unknown as (context: object, input: object) => State)({ state }, { event })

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
    return notesOf(start(event).deeds).map(({ path, title, did }) => [path, title, did])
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

/** What a conversation makes of a call that another program has made for the agent. */
function bridged(tool: string, input: object, text: string, { name = 'agy_tool', ...result }: { name?: string; isError?: boolean; meta?: object } = {}): unknown {
  const { meta, ...rest } = result
  const call = { type: 'tool/call', seq: 7, data: { callId: 'c1', name, arguments: JSON.stringify({ run: 'r', step: 11, tool, server: 'dsh-tools-1', input }) } }
  const end = { type: 'tool/result', seq: 8, data: { message: { source: { callId: 'c1' }, content: [{ type: 'text', text }], isError: false, ...rest }, ...meta && { meta } } }
  if (match(call.type, call.data) === null) return undefined
  assert.deepEqual(match(call.type, call.data), { id: 'c1', role: 'start' })
  const begun = start(call)
  assert.deepEqual(begun.deeds, [])
  if (match(end.type, end.data) === null) return []
  assert.deepEqual(match(end.type, end.data), { id: 'c1', role: 'update' })
  return update(begun, end).deeds.map(({ call: _, ...deed }) => deed)
}

test('what another program does for the agent is read from the call and the reply', () => {
  const [path, trash] = ['/home/data/dsh-plugin-agent-note/notes/20261224-090000000.md', '/home/data/dsh-plugin-agent-note/notes/.trash/20261224-090000000.md']
  assert.deepEqual(bridged('note_write', { content: '# 周会纪要\n\n内容', folder: '' }, `Created note ${path}`), [{ did: 'wrote', path, title: '周会纪要' }])
  assert.deepEqual(bridged('note_edit', { path, old_string: 'a', new_string: 'b' }, `Edited note ${path}`), [{ did: 'edited', path, title: '' }])
  assert.deepEqual(bridged('note_edit', { path, old_string: 'a', new_string: 'b', replace_all: true }, `Edited note ${path} in 3 places`), [{ did: 'edited', path, title: '', count: 3 }])
  assert.deepEqual(bridged('note_manage', { action: 'trash', path }, `Moved the note to the trash. To bring it back, restore ${trash}`), [{ did: 'trashed', path: trash, title: '', from: path }])
  assert.deepEqual(bridged('note_comment', { action: 'reply', path, id: 'k3', outcome: 'changed', text: 'x' }, 'Replied. No comment is waiting for your reply'), [{ did: 'changed', path, title: '' }])
})

test('nothing is made up from what another program says', () => {
  const path = '/library/a.md'
  // It did not work, or the reply is about something that does not show in a note.
  assert.deepEqual(bridged('note_write', { path, content: 'x' }, `Created note ${path}`, { isError: true }), [])
  assert.deepEqual(bridged('note_write', { path, content: 'x' }, 'note "a" changed since you last read it'), [])
  assert.deepEqual(bridged('note_manage', { action: 'pin', path }, 'Pinned the note'), [])
  // The reply is one of another tool, or does not say which note it is.
  assert.deepEqual(bridged('note_list', {}, `Created note ${path}`), [])
  assert.deepEqual(bridged('note_comment', { action: 'reply', path: 'a.md', outcome: 'changed' }, 'Replied. No comment is waiting for your reply'), [])
  assert.deepEqual(bridged('note_comment', { action: 'reply', path, outcome: 'done' }, 'Replied. No comment is waiting for your reply'), [])
  // Other calls, and those the agent has made itself.
  assert.equal(bridged('read_file', { Path: '/mcp/note_write.json' }, `Created note ${path}`), undefined)
  assert.equal(bridged('note_write', { content: 'x' }, `Created note ${path}`, { name: 'note_write' }), undefined)
  for (const written of ['{"tool":"note_write","input":', '{"tool":"note_write"}', '{"tool":["note_write"],"input":{}}', undefined]) assert.equal(match('tool/call', { callId: 'c1', name: 'agy_tool', arguments: written }), null)
  // A command that says the same is not on record as a call of these tools, so there is nothing it belongs to.
  assert.deepEqual(match('tool/result', { message: { source: { callId: 'c2' }, content: [{ type: 'text', text: `Created note ${path}` }] } }), { id: 'c2', role: 'update' })
  assert.equal((noteDeeds.buildViewNode as unknown as (context: object) => unknown)({ key: 'k', id: 'c2' }), null)
  assert.equal(match('tool/result', { message: { source: { callId: 'c2' }, content: [{ type: 'text', text: 'done' }] } }), null)
})
