/** There is an empty conversation to begin in, one for each workspace, and it is nobody else's. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dsh, TWO } from '../../../test-setup/dsh.ts'
import { NOTHING } from '../../shared-with-plugins/client/written.ts'

test('one is started for each workspace, and only once', async () => {
  const { talk: { blanks }, done, rows } = dsh([], TWO)
  assert.equal(blanks.in('w', undefined), undefined)
  await Promise.all([blanks.prepare('w'), blanks.prepare('w')])
  await blanks.prepare('w')
  await blanks.prepare('v')
  assert.deepEqual([done, blanks.in('w', undefined), blanks.in('v', undefined), blanks.in(undefined, undefined)], [['create new0 in w', 'create new1 in v'], 'new0', 'new1', undefined])
  assert.deepEqual(rows.map(({ preset }) => preset), ['standard', 'standard'])
})

test('the first message goes to it, and it is none any more', async () => {
  const { talk, done } = dsh([])
  await talk.blanks.prepare('w')
  const blank = talk.blanks.in('w', undefined)
  assert.equal(await talk.send({ workspace: 'w', blank }, { text: 'hi', name: 'hi' }), 'new0')
  assert.deepEqual(done, ['create new0 in w', 'queue new0: hi', 'rename new0: hi'])
  assert.deepEqual([talk.blanks.in('w', undefined), talk.blanks.known('new0')], [undefined, undefined])
  await talk.blanks.prepare('w')
  assert.equal(talk.blanks.in('w', undefined), 'new1')
})

test('one that dsh shows, or has made something else of, is not used', async () => {
  const { talk: { blanks }, rows } = dsh([])
  await blanks.prepare('w')
  assert.equal(blanks.in('w', 'new0'), undefined)
  rows[0]!.preset = 'ptc'
  Object.assign(rows[0]!, { projectionValues: { agentPreset: 'ptc' } })
  assert.deepEqual([blanks.in('w', undefined), blanks.known('new0')], [undefined, undefined])
  await blanks.prepare('w')
  assert.equal(blanks.in('w', undefined), 'new1')
})

test('one that dsh has shown is the user\'s from then on', async () => {
  const { talk, done } = dsh([{ id: 'b' }])
  await talk.blanks.prepare('w')
  talk.shown('b')
  assert.equal(talk.blanks.in('w', 'b'), 'new1')
  talk.shown('new1')
  // They have gone to another one meanwhile, and find it empty when they come back.
  assert.equal(talk.blanks.in('w', 'b'), undefined)
  await talk.blanks.prepare('w')
  assert.deepEqual([talk.blanks.in('w', 'b'), done], ['new2', ['create new1 in w', 'create new2 in w']])
})

test('who wants a new conversation gets back to the empty one they have begun to write in', async () => {
  const kept: Record<string, string> = { 'dsh.conversation.x': '{"draft":"half a sentence"}', 'dsh.conversation.far': '{"draft":"x"}', 'dsh.conversation.old': '{"draft":"x"}', 'dsh.conversation.said': '{"draft":"x"}' }
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (key: string) => kept[key] ?? null } })
  try {
    const { talk, done } = dsh([{ id: 'far', blank: true, workspace: 'v' }, { id: 'old', blank: true, archived: true }, { id: 'said' }, { id: 'x', blank: true }], TWO)
    await talk.blanks.prepare('w')
    // dsh takes the one that is kept here, as it is the latest.
    talk.shown('new4')
    assert.deepEqual([done, talk.blanks.in('w', 'x')], [['create new4 in w', 'open x'], 'new4'])
    // What the box has in the field of it is not what they have written on the page.
    const field = { draft: NOTHING, written: NOTHING, put: () => {}, subscribe: () => () => {} }
    const leave = talk.seats.take('new4', field, { text: 'in the box', references: [] }, () => {})
    kept['dsh.conversation.new4'] = '{"draft":"in the box"}'
    talk.shown('new4')
    assert.deepEqual(done.slice(2), ['open x'])
    leave()
    // They have begun in this one as well.
    kept['dsh.conversation.new4'] = '{"draft":"more"}'
    talk.shown('new4')
    assert.deepEqual([done.slice(3), talk.blanks.in('w', 'x')], [[], undefined])
  } finally {
    if (before === undefined) Reflect.deleteProperty(globalThis, 'localStorage')
    else Object.defineProperty(globalThis, 'localStorage', before)
  }
})

test('when none can be started, the user hears of it with their message, and not before', async () => {
  const { talk: { blanks }, trouble } = dsh([])
  trouble.with = new Error('no')
  await blanks.prepare('w')
  assert.equal(blanks.in('w', undefined), undefined)
  delete trouble.with
  await blanks.prepare('w')
  assert.equal(blanks.in('w', undefined), 'new0')
})
