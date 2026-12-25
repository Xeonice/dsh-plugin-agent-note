/** How a message gets into a conversation, and why it sometimes cannot. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import { dsh, reasonOf } from '../../../test-setup/dsh.ts'
import { isWithoutTool, newRequest, type Provided } from './conversation.ts'

test('a message goes to an agent at work while it works, and to one that rests as its next turn', async () => {
  const { conversations, got } = dsh({ busy: { running: true }, idle: {} })
  await conversations.send('busy', 'one', newRequest())
  await conversations.send('idle', 'two', newRequest())
  assert.deepEqual(got, ['steer busy: one', 'queue idle: two'])
})

test('a conversation that cannot take a message gets none, and the user hears why', async () => {
  const { conversations, got } = dsh({ archived: { archived: true }, removed: { removed: true }, closed: { openState: 'failed' }, full: { refuses: 'too long' } })
  const send = (id: string): Promise<void> => conversations.send(id, 'text', newRequest())
  await assert.rejects(send('gone'), reasonOf('missing'))
  await assert.rejects(send('removed'), reasonOf('missing'))
  await assert.rejects(send('archived'), reasonOf('archived'))
  await assert.rejects(send('closed'), reasonOf('closed'))
  await assert.rejects(send('full'), /too long/)
  assert.deepEqual(got, [])
})

test('right after the page has loaded, sending waits until dsh knows its conversations', async () => {
  const { conversations, got, become } = dsh({ s: {} })
  become('loading')
  const sent = conversations.send('s', 'text', newRequest())
  await new Promise((resolve) => { setImmediate(resolve) })
  assert.deepEqual(got, [])
  become('ready')
  await sent
  assert.deepEqual(got, ['queue s: text'])
})

test('an agent that works by programs does not get the tool through some providers', () => {
  const list = (projectionValues: object): SessionListState => ({ byId: { s: { projectionValues } } }) as unknown as SessionListState
  const google: Provided = { provider: 'antigravity' }
  const other: Provided = { provider: 'deepseek' }
  const isWithout = (agentPreset: string, modelSelection?: object, standing?: Provided | null): boolean => isWithoutTool('s', list({ agentPreset, ...modelSelection && { modelSelection } }), standing)
  assert.equal(isWithout('ptc', { lastUsed: google }), true)
  assert.equal(isWithout('standard', { lastUsed: google }), false)
  // The one that was chosen for the next message is what counts,
  assert.equal(isWithout('ptc', { next: other, lastUsed: google }), false)
  assert.equal(isWithout('ptc', { next: google, lastUsed: other }), true)
  // and where none was yet, the one dsh would take.
  assert.equal(isWithout('ptc', {}, google), true)
  assert.equal(isWithout('ptc', {}, null), false)
  // Nobody is warned of what is not known.
  assert.equal(isWithout('ptc'), false)
  assert.equal(isWithoutTool('gone', list({}), google), false)
})

test('which model a conversation goes on with is only asked for one that is on the page', () => {
  const { conversations } = dsh({ s: {} })
  assert.equal(conversations.choiceOf('s'), undefined, 'this dsh has none to choose from')
  conversations.models = { directoryFor: session => ({ store: { getSnapshot: () => ({ current: { provider: `of ${session}` } }), subscribe: () => () => {} } }) }
  assert.equal(conversations.choiceOf('s')?.getSnapshot().current?.provider, 'of s')
  assert.equal(conversations.choiceOf('gone'), undefined)
})
