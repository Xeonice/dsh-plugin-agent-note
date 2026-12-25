/** The replies of the note tools say enough to tell from them what was done: they are read back here as a conversation does. */
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'node:test'
import { startAgent } from '../../test-setup/agents.ts'
import { noteDeeds, type NoteDeed } from '../client/in-conversations/turn-notes.ts'
import type { OnRecord } from './contract.ts'

/** What a conversation makes of a call that another program has made for the agent. */
function readBridged(tool: string, input: object, text: string): readonly NoteDeed[] {
  const { start, update } = noteDeeds as unknown as Record<'start' | 'update', (context: object, match: object) => { readonly deeds: readonly NoteDeed[] }>
  const state = start({}, { event: { type: 'tool/call', data: { callId: 'c', name: 'agy_tool', arguments: JSON.stringify({ tool, input }) } } })
  return update({ state }, { event: { type: 'tool/result', data: { message: { source: { callId: 'c' }, content: [{ type: 'text', text }] } } } }).deeds
}

test('a conversation learns which note a call was about, and what it did', async () => {
  const { base, agent, file, onRecord, shown } = await startAgent()
  const did = async (name: string, args: Record<string, unknown>): Promise<unknown> => {
    const value = await agent.call(name, args)
    const record = onRecord(name, args, value) as OnRecord
    // Of an agent that comes through another program, only the reply is there to tell it by.
    const deeds = readBridged(name, args, shown(name, args, value))
    const { did, path, from, count = 1 } = record
    if (did === undefined || did === 'emptied') assert.deepEqual(deeds, [])
    else assert.deepEqual(deeds.map(({ did, path, from, count = 1 }) => ({ did, path, from, count })), [{ did, path, from, count }])
    return record
  }
  const path = file('plan')
  assert.deepEqual(await did('note_write', { name: 'plan', content: '# Plan\n\nStart' }), { path, title: 'Plan', did: 'wrote' })
  assert.deepEqual(await did('note_write', { path, content: '# Release\n\nStart' }), { path, title: 'Release', did: 'rewrote' })
  assert.deepEqual(await did('note_edit', { path, old_string: '# Release', new_string: '' }), { path, title: 'Start', did: 'edited', count: 1 })
  assert.deepEqual(await did('note_edit', { path, old_string: 't', new_string: 'T', replace_all: true }), { path, title: 'STarT', did: 'edited', count: 2 })
  await agent.edit(path, 'STarT', 'Start')
  assert.deepEqual(await did('note_comment', { action: 'ask', path, text: 'When?' }), { path, title: 'Start', did: 'asked' })
  assert.deepEqual(await did('note_comment', { action: 'list', path }), { path, title: 'Start' })
  const { comments } = await agent.comment('list', path)
  for (const outcome of ['changed', 'declined', 'question']) {
    assert.deepEqual(await did('note_comment', { action: 'reply', path, id: comments![0]!.id, outcome, text: 'x' }), { path, title: 'Start', did: outcome })
  }
  assert.deepEqual(await did('note_manage', { action: 'pin', path }), { path, title: 'Start' })
  assert.deepEqual(await did('note_list', {}), { total: 1 })
  const moved = join(base, 'home/data/dsh-plugin-agent-note/notes/plan.md')
  assert.deepEqual(await did('note_manage', { action: 'move', path, folder: '' }), { path: moved, title: 'Start', did: 'moved', from: path })
  await agent.read(moved)
  const trashed = join(moved, '../.trash/plan.md')
  assert.deepEqual(await did('note_manage', { action: 'trash', path: moved }), { path: trashed, title: 'Start', did: 'trashed', from: moved })
  assert.deepEqual(await did('note_manage', { action: 'restore', path: trashed }), { path: moved, title: 'Start', did: 'restored', from: trashed })
  assert.deepEqual(await did('note_manage', { action: 'create_folder', name: 'Work' }), {})
  assert.deepEqual(await did('note_manage', { action: 'delete_folder', folder: 'Work' }), { title: 'Work', count: 0 })
  await agent.manage('create_folder', { name: 'Work' })
  await agent.manage('move', { path: moved, folder: 'Work' })
  assert.deepEqual(await did('note_manage', { action: 'delete_folder', folder: 'Work' }), { path: join(moved, '../.trash/Work/plan.md'), title: 'Work', did: 'emptied', count: 1 })
})
