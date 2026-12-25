/** How the box is for what is known of the conversation, and of what it is over. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dsh, state, type Row } from '../../../test-setup/dsh.ts'
import { boxNow, goalOf } from './what-shows.ts'

type Given = Partial<Omit<Parameters<typeof boxNow>[0], 'goal' | 'subject' | 'sessions'>> & Partial<Parameters<typeof boxNow>[0]['subject']> & { readonly chosen?: Parameters<typeof goalOf>[1] }
const [enough, other] = [true, false].map(isEnough => ({ id: `${isEnough}`, icon: '', label: '', isEnough, onDrop: () => {} })) as [never, never]

function now(rows: Row[], { chosen, last, askers = [], enclosures = [], onSession, ...given }: Given = {}, phase = 'ready') {
  const it = dsh(rows)
  it.become(phase)
  const [sessions, workspaces] = state(it)
  const goal = goalOf({ root: undefined, last, askers }, chosen, sessions, workspaces)
  return { ...goal, ...boxNow({ goal, subject: { last, askers, enclosures, onSession }, followed: undefined, state: undefined, isSent: false, waiting: undefined, sessions, isWanted: false, isShownByDsh: false, canBeWithout: false, text: '', pictures: 0, ...given }) }
}

test('nothing can be sent before there is something to say, while something is on its way, or before dsh knows where to', () => {
  assert.equal(now([]).canSend, false)
  assert.equal(now([], { text: ' \n' }).canSend, false)
  for (const given of [{ text: 'x' }, { pictures: 1 }, { enclosures: [enough] }]) {
    assert.equal(now([], given).canSend, true)
    assert.equal(now([], { ...given, state: { isGoing: true } }).canSend, false)
    assert.equal(now([], given, 'loading').canSend, false)
  }
  assert.equal(now([], { enclosures: [other] }).canSend, false, 'a passage needs a question')
})

test('the button stops the agent that is at work here, unless the user adds something', () => {
  const busy = [{ id: 's', running: true }]
  const here = { last: 's', followed: ['s'] }
  assert.equal(now(busy, here).canStop, true)
  assert.equal(now(busy, { last: 's' }).canStop, false, 'it is busy with something else')
  assert.equal(now(busy, { last: 's', isWanted: true }).canStop, true)
  assert.deepEqual([now(busy, { ...here, enclosures: [enough] })].map(({ canStop, canSend }) => [canStop, canSend]), [[true, true]], 'comments go along by themselves')
  for (const given of [{ text: 'x' }, { pictures: 1 }, { state: { isGoing: true } as const }]) assert.equal(now(busy, { ...here, ...given }).canStop, false)
})

test('a message goes where the user has chosen, or to the one they have written to last, before those that ask', () => {
  const rows = [{ id: 'last' }, { id: 'asks' }, { id: 'chosen' }, { id: 'away', archived: true }]
  const about = { last: 'last', askers: ['asks'] }
  assert.deepEqual([now(rows, about), now(rows, { askers: ['asks'] }), now(rows, { ...about, chosen: { session: 'chosen' } }), now(rows, { ...about, chosen: { session: 'away' } })].map(({ session }) => session), ['last', 'asks', 'chosen', 'last'])
  assert.equal(now(rows, { ...about, chosen: { workspace: 'w' } }).session, undefined)
})

test('the field says what comes next', () => {
  const says = (given: Given, running = false): string | undefined => now([{ id: 's', running }], given).placeholder
  assert.deepEqual([
    says({}), says({ last: 's' }), says({ last: 's', followed: ['s'] }, true), says({ last: 's', followed: ['s'], enclosures: [enough] }, true), says({ last: 's', enclosures: [enough], waiting: 'here' }), says({ enclosures: [other], pictures: 1 }),
  ], [undefined, 'box.goOn', 'box.more', 'box.optional', 'box.answerFirst', undefined])
})

test('a conversation that was sent something is news as soon as there is a place to keep it, and not while something is on its way', () => {
  const [rows, onSession] = [[{ id: 's' }, { id: 'n' }], () => {}]
  const sent = { last: 's', chosen: { session: 'n' }, isSent: true }
  assert.equal(now(rows, { ...sent, onSession }).news, 'n')
  assert.equal(now(rows, sent).news, undefined)
  assert.equal(now(rows, { ...sent, onSession, isSent: false }).news, undefined, 'it is only chosen')
  assert.equal(now(rows, { ...sent, onSession, state: { isGoing: true } }).news, undefined)
  assert.equal(now(rows, { ...sent, onSession, last: 'n' }).news, undefined)
})

test('a conversation that is at work on it by itself is shown, and another one that is only chosen is not', () => {
  const busy = [{ id: 's', running: true }, { id: 'n', running: true }]
  assert.equal(now(busy, { last: 's' }).isAtWork, true)
  assert.equal(now(busy, { askers: ['n'] }).isAtWork, true)
  assert.equal(now(busy, { last: 's', chosen: { session: 'n' } }).isAtWork, false)
  assert.equal(now(busy, { last: 's', state: { isGoing: true } }).isAtWork, false)
  assert.equal(now([{ id: 's' }], { last: 's' }).isAtWork, false, 'it has come to rest')
})

test('that an agent can do nothing with it is said once there is something', () => {
  const rows = [{ id: 's', projectionValues: { agentPreset: 'ptc', modelSelection: { lastUsed: { provider: 'antigravity' } } } }]
  assert.deepEqual([{}, { text: 'x' }, { enclosures: [other] }, { enclosures: [other], state: { isGoing: true } as const }].map(given => now(rows, { last: 's', ...given }).isInVain), [false, true, true, false])
})

test('what dsh shows as well is only opened where that goes without its message field, and one line tells of it elsewhere', () => {
  const here = { last: 's', isWanted: true }
  const shows = (given: Given): boolean[] => [now([{ id: 's' }], { ...here, ...given })].flatMap(({ isOpen, canOpen, isFollowed }) => [isOpen, canOpen, isFollowed])
  assert.deepEqual(shows({}), [true, true, false])
  assert.deepEqual(shows({ isShownByDsh: true, canBeWithout: true }), [true, true, false])
  assert.deepEqual(shows({ isShownByDsh: true }), [false, false, true])
  assert.deepEqual(shows({ isShownByDsh: true, isWanted: false }), [false, false, false], 'nobody has asked to see it')
  assert.equal(now([], { isWanted: true, canBeWithout: true }).canOpen, false, 'there is none')
})

test('the user has seen what came of it once the agent is at rest with all of it there to see', () => {
  const isSeen = (given: Given, running = false): boolean => now([{ id: 's', running }], { last: 's', ...given }).isSeen
  assert.equal(isSeen({ isWanted: true }), true)
  assert.equal(isSeen({ isShownByDsh: true }), true, 'dsh has it there')
  assert.equal(isSeen({ followed: ['s'] }), false, 'that is only a line of it')
  assert.equal(isSeen({ isWanted: true }, true), false)
  assert.equal(isSeen({ isWanted: true, waiting: 'here' }), false)
  assert.equal(isSeen({ isWanted: true, state: { isGoing: true } }), false)
  assert.equal(now([], { isWanted: true }).isSeen, false)
  const isDone = (given: Given): boolean => now([{ id: 's' }], { last: 's', isWanted: true, ...given }).isDone
  assert.deepEqual([{}, { text: ' ' }, { enclosures: [other] }, { text: 'and' }, { pictures: 1 }, { waiting: 'here' as const }].map(isDone), [true, true, true, false, false, false], 'they may have begun to say more')
})
