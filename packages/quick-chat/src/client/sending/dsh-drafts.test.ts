/** What the user has begun on a page of dsh can be told from what dsh keeps, and whatever else is there is no reason to fail. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hasBegunIn } from './dsh-drafts.ts'

test('dsh keeps plain text, and text with references in it', () => {
  const kept: Record<string, string> = {
    plain: '{"draft":"half a sentence","view":null}',
    rich: '{"draft":{"text":"see @a.ts","references":[]}}',
    empty: '{"draft":""}',
    blank: '{"draft":{"text":"  ","references":[]}}',
    other: '["x"]',
    broken: '{',
  }
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (key: string) => kept[key.replace('dsh.conversation.', '')] ?? null } })
  try {
    assert.deepEqual([...Object.keys(kept), 'none'].filter(hasBegunIn), ['plain', 'rich'])
  } finally {
    if (before === undefined) Reflect.deleteProperty(globalThis, 'localStorage')
    else Object.defineProperty(globalThis, 'localStorage', before)
  }
  assert.equal(hasBegunIn('plain'), false)
})
