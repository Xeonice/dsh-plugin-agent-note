/** What the box says of notes in a conversation. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { listOf, row } from '../../../test-setup/lists.ts'
import type { LibraryState } from '../library.ts'
import { enTalk, type TalkTranslate } from '../talk-locales.ts'
import { readingFrom, readingOf } from './reading.ts'

const t: TalkTranslate = (key, params = {}) => enTalk[key].replace(/\{(\w+)\}/g, (_, name: string) => String(params[name]))
const call = (name: string, args: Record<string, string>) => ({ name, args: { text: (key: string) => args[key] }, subCalls: [] }) as never

test('a call is said with the title of the note, and one that is about none is not', () => {
  const { doing } = readingOf(listOf('/lib', [], row('/lib/a.md', 'Plan')), t)
  assert.deepEqual([doing(call('note_edit', { path: '/lib/a.md' })), doing(call('note_edit', {})), doing(call('bash', {}))], ['Editing "Plan"', 'Editing a note', undefined])
})

test('it is the same for as long as the list of notes is', () => {
  let state: LibraryState = { query: '' }
  const { getSnapshot } = readingFrom({ getSnapshot: () => state, subscribe: () => () => {} }, t)
  const first = getSnapshot()
  state = { query: 'x' }
  assert.equal(getSnapshot(), first)
  state = { query: 'x', list: listOf('/lib', []) }
  assert.notEqual(getSnapshot(), first)
})
