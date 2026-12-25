/** What a conversation says about the calls an agent makes with `md_comment`. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readCall } from '../src/client/call.ts'

const args = (given: Partial<Record<string, string>>) => ({ text: (key: string): string | undefined => given[key] })

test('a call says which file it is about, before and after the Host has answered', () => {
  assert.deepEqual(readCall(args({}), undefined, '/w'), { doing: 'list' }, 'the agent has only begun to write it')
  assert.deepEqual(readCall(args({ action: 'list', path: 'docs/plan.md' }), undefined, '/w'), { doing: 'list', path: '/w/docs/plan.md' })
  assert.deepEqual(readCall(args({ action: 'list', path: '/v/plan.md' }), undefined, '/w'), { doing: 'list', path: '/v/plan.md' })
  // It may have been called by a link, and the Host knows where that leads.
  assert.deepEqual(readCall(args({ action: 'list', path: 'link.md' }), { path: '/w/docs/plan.md', left: 2 }, '/w'), { doing: 'list', path: '/w/docs/plan.md', left: 2 })
})

test('an answer says what became of the comment', () => {
  assert.deepEqual(readCall(args({ action: 'reply', path: '/w/plan.md', outcome: 'changed' }), { path: '/w/plan.md', left: 0 }, '/w'), { doing: 'reply', path: '/w/plan.md', outcome: 'changed', left: 0 })
  assert.deepEqual(readCall(args({ action: 'reply', path: '/w/plan.md', outcome: 'chan' }), undefined, '/w'), { doing: 'reply', path: '/w/plan.md' })
})

test('what another version has put on record does no harm', () => {
  for (const meta of [null, 'x', { path: 1, left: 'many' }]) assert.deepEqual(readCall(args({ path: '/w/plan.md' }), meta, undefined), { doing: 'list', path: '/w/plan.md' })
})
