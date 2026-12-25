/** What the page makes of a call of the note tools. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { noteCall } from './note-call.ts'

test('a row says which note an agent works on, as soon as that is known', () => {
  const call = (tool: string, args: Record<string, string>, meta = {}): object => noteCall(tool, { text: key => args[key] }, meta, '/w', path => path === '/lib/1.md' ? 'My plan' : undefined)
  assert.deepEqual(call('note_edit', {}), { doing: 'edit' })
  assert.deepEqual(call('note_edit', { path: '/lib/1.md' }), { doing: 'edit', path: '/lib/1.md', title: 'My plan' })
  assert.deepEqual(call('note_edit', { path: '.dsh/notes/plan.md' }), { doing: 'edit', path: '/w/.dsh/notes/plan.md', title: 'plan' })
  assert.deepEqual(call('note_write', { name: 'plan', content: '# Release *plan*\n\ntext' }), { doing: 'write', path: '/w/.dsh/notes/plan.md', title: 'Release plan' })
  assert.deepEqual(call('note_write', { folder: '', content: '' }), { doing: 'write' })
  assert.deepEqual(call('note_write', { folder: '', content: '' }, { path: '/lib/2.md', title: 'New' }), { doing: 'write', path: '/lib/2.md', title: 'New' })
  assert.deepEqual(call('note_manage', { action: 'trash', path: '/lib/1.md' }), { doing: 'trash', title: 'My plan' })
  assert.deepEqual(call('note_manage', { action: 'mo', path: '/lib/1.md' }), { doing: 'manage', path: '/lib/1.md', title: 'My plan' })
  assert.deepEqual(call('note_comment', { action: 'reply', path: '/lib/1.md' }), { doing: 'reply', path: '/lib/1.md', title: 'My plan' })
})
