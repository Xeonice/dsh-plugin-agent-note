/** Which conversation a message about a note goes to, what gets there, and that a failure says what the user can do. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TWO, dsh, state, type Row } from '../../../test-setup/dsh.ts'
import { ignoredIn } from '../../../../md-comments/src/shared-with-plugins/client/ignored.ts'
import type { Thread } from '../../../../md-comments/src/shared-with-plugins/both/threads.ts'
import { Talk, TalkError, conversationsOf, isThere, isWithoutTools, stateOf, targetFor, waitingIn, workspaceFor } from './conversations.ts'

const reasonOf = (reason: string) => (error: unknown): boolean => error instanceof TalkError && error.reason === reason

const PNG = { id: 'p', name: 'chart.png', mediaType: 'image/png', data: 'AAAA' } as const

test('the user can choose among conversations they know, those around the note first', () => {
  const rows: Row[] = [
    { id: 'old', updatedAt: 1 }, { id: 'new', updatedAt: 5, running: true }, { id: 'far', updatedAt: 9, workspace: 'v' }, { id: 'blank', blank: true, updatedAt: 9 },
    { id: 'child', origin: 'subagent', updatedAt: 9 }, { id: 'aside', origin: 'side', updatedAt: 9 }, { id: 'again', origin: 'rewind', updatedAt: 3 }, { id: 'archived', archived: true, updatedAt: 9 },
  ]
  const [sessions, workspaces] = state(dsh(rows, TWO))
  assert.deepEqual(conversationsOf(sessions, workspaces, '/w').map(({ id }) => id), ['new', 'again', 'old', 'far'])
  assert.deepEqual(conversationsOf(sessions, workspaces).map(({ id }) => id), ['far', 'new', 'again', 'old'])
  assert.deepEqual(conversationsOf(sessions, workspaces, '/w')[0], { id: 'new', title: 'about new', running: true })
  assert.deepEqual(['old', 'archived', 'gone'].map(id => stateOf(id, sessions, workspaces)), ['there', 'archived', 'missing'])
})

test('a new conversation starts where the note is, or where the user was last', () => {
  const both = dsh([{ id: 'a', updatedAt: 1 }, { id: 'b', updatedAt: 2, workspace: 'v' }, { id: 'c', updatedAt: 3, blank: true }], TWO)
  assert.equal(workspaceFor('/w', ...state(both)), 'w')
  assert.equal(workspaceFor(undefined, ...state(both)), 'v')
  assert.equal(workspaceFor('/no/longer/there', ...state(both)), 'v')
  assert.equal(workspaceFor(undefined, ...state(dsh([], [...TWO, { id: 'd', path: '/d', title: 'default-workspace' }]))), 'd')
  assert.equal(workspaceFor(undefined, ...state(dsh([], TWO))), 'w')
  assert.equal(workspaceFor(undefined, ...state(dsh([], []))), undefined)
})

test('comments go to the conversation that had the note last, as long as it can go on', () => {
  const it = state(dsh([{ id: 'a' }, { id: 'archived', archived: true }], TWO))
  assert.deepEqual(targetFor(['a'], '/v', ...it), { session: 'a' })
  for (const about of [['archived'], ['gone'], []]) assert.deepEqual(targetFor(about, '/v', ...it), { workspace: 'v' })
  assert.deepEqual(targetFor(['archived', 'gone', 'a'], '/v', ...it), { session: 'a' })
  // For a moment after its first message, the list still has it as an empty one.
  const first = state(dsh([{ id: 'a', blank: true }]))
  assert.deepEqual(targetFor(['a'], undefined, ...first), { session: 'a' })
  assert.deepEqual(conversationsOf(...first), [])
})

test('a new conversation about a note has the tools for notes, whatever the user works in otherwise', async () => {
  const { talk, rows, presets, done } = dsh([{ id: 'mine', preset: 'ptc' }])
  assert.equal(await talk.send({ workspace: 'w' }, { text: 'one', name: 'One' }), 'new1')
  assert.equal(rows[1]!.preset, 'standard')
  // A dsh without that one still has conversations.
  presets.delete('standard')
  assert.equal(await talk.send({ workspace: 'w' }, { text: 'two', name: 'Two' }), 'new2')
  assert.equal(rows[2]!.preset, undefined)
  assert.deepEqual(done.filter(line => line.startsWith('create')), ['create new1 in w', 'create new2 in w'])
})

test('a conversation that may have been started is not started once more', async () => {
  const { talk, trouble, rows, done } = dsh([])
  for (const failure of [new Error('no answer'), Object.assign(new Error('no answer'), { rpcError: { code: 'transport' } })]) {
    trouble.with = failure
    await assert.rejects(talk.send({ workspace: 'w' }, { text: 'one', name: 'One' }), failure)
  }
  assert.deepEqual([rows, done], [[], ['create fails', 'create fails']])
})

test('a message that failed goes to the conversation that was started for it, unless that has become another one', async () => {
  const { talk, rows, presets, services: { sessions } } = dsh([])
  const send = (text: string): Promise<string> => talk.send({ workspace: 'w' }, { text, name: text })
  const refuse = async (text: string): Promise<Row> => {
    const { create } = sessions
    sessions.create = async (options) => {
      const id = await create(options)
      rows.at(-1)!.refuses = { code: 'x', message: 'no room' }
      return id
    }
    await assert.rejects(send(text), /no room/)
    sessions.create = create
    const row = rows.at(-1)!
    delete row.refuses
    return row
  }
  const kept = await refuse('one')
  kept.projectionValues = { agentPreset: 'standard' }
  assert.equal(await send('one'), kept.id)
  // The user has started one of their own, and dsh gave them this, which was empty.
  const taken = await refuse('two')
  taken.projectionValues = { agentPreset: 'ptc' }
  assert.equal(await send('two'), 'new2')
  // It was as it is now from the start.
  presets.delete('standard')
  const other = await refuse('three')
  other.projectionValues = { agentPreset: 'ptc' }
  assert.equal(await send('three'), other.id)
})

test('it is said of a conversation when its agent has no tools for notes, and only when that is known', () => {
  const [neon, other] = [{ provider: 'antigravity', model: 'gemini-4-neon' }, { provider: 'deepseek', model: 'deepseek-v4' }]
  const of = (projectionValues?: object): boolean => isWithoutTools('a', state(dsh([{ id: 'a', ...projectionValues && { projectionValues } }]))[0])
  assert.equal(of({ agentPreset: 'ptc', modelSelection: { lastUsed: neon, next: null } }), true)
  // What counts is who gets the next message.
  assert.equal(of({ agentPreset: 'ptc', modelSelection: { lastUsed: other, next: neon } }), true)
  assert.equal(of({ agentPreset: 'ptc', modelSelection: { lastUsed: neon, next: other } }), false)
  assert.equal(of({ agentPreset: 'standard', modelSelection: { lastUsed: neon, next: null } }), false)
  for (const unknown of [undefined, {}, { agentPreset: null }, { agentPreset: 'ptc' }, { agentPreset: 'ptc', modelSelection: { lastUsed: null, next: null } }, { modelSelection: { lastUsed: neon, next: null } }]) assert.equal(of(unknown), false)
  assert.equal(isWithoutTools(undefined, state(dsh([]))[0]), false)
  // Nothing was said in it yet, and nothing chosen. The next message goes to the model that is there for such ones.
  const fresh = (standing: { provider: string } | null | undefined, modelSelection?: object): boolean =>
    isWithoutTools('a', state(dsh([{ id: 'a', projectionValues: { agentPreset: 'ptc', ...modelSelection && { modelSelection } } }]))[0], standing)
  assert.deepEqual([neon, other, null, undefined].map(standing => fresh(standing, { lastUsed: null, next: null })), [true, false, false, false])
  assert.deepEqual([fresh(neon, { lastUsed: other, next: other }), fresh(neon)], [false, false])
})

test('dsh says which model a conversation goes on with as long as it is on the page', () => {
  const { talk } = dsh([{ id: 'a' }])
  const current = { provider: 'antigravity' }
  class Choice {
    readonly #current = { current }
    getSnapshot(): { readonly current: typeof current } { return this.#current }
    subscribe(): () => void { return () => {} }
  }
  const reference = talk.hold('a')
  assert.equal(talk.choiceOf('a'), undefined, 'there may be nothing to choose with')
  talk.models = { directoryFor: () => ({ store: new Choice() }) }
  const { getSnapshot } = talk.choiceOf('a')!
  assert.equal(getSnapshot().current, current)
  reference.release()
  assert.equal(talk.choiceOf('a'), undefined)
})

test('comments are left without an answer once their conversation has come to rest', () => {
  const { talk } = dsh([
    { id: 'rests' }, { id: 'works', running: true }, { id: 'child', running: true, origin: 'subagent' }, { id: 'done', origin: 'subagent' },
    { id: 'waits', children: ['done', 'child'] }, { id: 'goes on', children: ['done'], parked: 'system' }, { id: 'stopped', parked: 'user' },
  ])
  const thread = (id: string, session: string | undefined, more: Partial<Thread> = {}): Thread => ({ id, messages: [{ by: 'user', at: 1, text: 'x' }], ...session !== undefined && { sent: { session, messages: 1 } }, ...more })
  const answered: Partial<Thread> = { messages: [{ by: 'user', at: 1, text: 'x' }, { by: 'agent', at: 2, text: 'y', session: 'rests', outcome: 'changed' }], sent: { session: 'rests', messages: 2 } }
  assert.deepEqual(ignoredIn([
    thread('left', 'rests'), thread('at work', 'works'), thread('gone', 'deleted'), thread('not sent', undefined),
    // Its agent goes on when another one is done, or it has not got there yet and goes along with the next message.
    thread('given to another', 'waits'), thread('nobody left', 'goes on'), thread('parked', 'stopped'),
    thread('answered', 'rests', answered), thread('closed', 'rests', { resolved: true }),
    thread('more to send', 'rests', { messages: [{ by: 'user', at: 1, text: 'x' }, { by: 'user', at: 2, text: 'y' }] }),
  ], talk.sessions.getSnapshot()), ['left', 'gone', 'nobody left'])
})

test('a message to an agent at work is seen at once, and a new conversation gets a name', async () => {
  const { talk, done, held } = dsh([{ id: 'idle' }, { id: 'busy', running: true }, { id: 'blank', blank: true, draft: 'half a sent' }])
  assert.equal(await talk.send({ session: 'idle' }, { text: 'one', name: 'name' }), 'idle')
  await talk.send({ session: 'busy' }, { text: 'two', name: 'name', pictures: [PNG] })
  // The empty conversation there is has words of the user's in it.
  assert.equal(await talk.send({ workspace: 'w' }, { text: 'three', name: 'name' }), 'new3')
  assert.deepEqual(done, ['queue idle: one', 'steer busy: [chart.png] two', 'create new3 in w', 'queue new3: three', 'rename new3: name'])
  assert.deepEqual([...held.values()], [0, 0, 0])
})

test('what cannot be sent says why', async () => {
  const picture = (reason: string): Row => ({ id: reason, refuses: { code: 'session/attachment-invalid', message: 'x', details: { reason } } })
  const { talk, done } = dsh([
    { id: 'full', refuses: { code: 'x', message: 'no room' } }, { id: 'archived', archived: true }, { id: 'removed', removed: true }, { id: 'broken', openState: 'error' },
    picture('MODEL_DOES_NOT_SUPPORT_IMAGES'), picture('TOO_MANY_IMAGES'),
  ])
  const send = (session: string): Promise<string> => talk.send({ session }, { text: 'x', name: '' })
  for (const [session, reason] of [['gone', 'missing'], ['removed', 'missing'], ['archived', 'archived'], ['broken', 'closed'], ['MODEL_DOES_NOT_SUPPORT_IMAGES', 'blind'], ['TOO_MANY_IMAGES', 'pictures']] as const) {
    await assert.rejects(send(session), reasonOf(reason), session)
  }
  await assert.rejects(send('full'), /no room/)
  await assert.rejects(dsh([], []).talk.send({ workspace: undefined }, { text: 'x', name: '' }), reasonOf('noWorkspace'))
  assert.deepEqual(done, [])
})

test('a model that takes no pictures gets a message without those that its text names, and no other', async () => {
  const named = { ...PNG, isNamed: true } as const
  const { talk, done } = dsh([{ id: 'blind', blind: true }, { id: 'sees' }])
  await talk.send({ session: 'blind' }, { text: 'one', name: '', pictures: [named] })
  await talk.send({ session: 'sees' }, { text: 'two', name: '', pictures: [named] })
  await assert.rejects(talk.send({ session: 'blind' }, { text: 'three', name: '', pictures: [named, PNG] }), reasonOf('blind'))
  assert.deepEqual(done, ['queue blind: one', 'queue sees: [chart.png] two'])
})

test('an agent at work can be stopped', async () => {
  const { talk, done, held } = dsh([{ id: 'busy', running: true }, { id: 'stuck', refuses: { code: 'x', message: 'not now' } }])
  await talk.stop('busy')
  assert.deepEqual(done, ['cancel busy'])
  await assert.rejects(talk.stop('stuck'), /not now/)
  await assert.rejects(talk.stop('gone'), reasonOf('missing'))
  assert.deepEqual([...held.values()], [0, 0])
})

test('nothing is sent before dsh knows its conversations', async () => {
  const { talk, done, become } = dsh([{ id: 'a' }])
  become('pending')
  const sent = talk.send({ session: 'a' }, { text: 'x', name: '' })
  await new Promise(resolve => setTimeout(resolve, 5))
  assert.deepEqual(done, [])
  become('ready')
  await sent
  assert.deepEqual(done, ['queue a: x'])
})

test('a conversation on the page is told which note is meant, once, and can be asked about a passage', () => {
  const { talk, rows } = dsh([{ id: 'a', draft: 'see ' }])
  assert.throws(() => { talk.offer('a', { mention: '@/n.md', label: 'Plan' }) }, reasonOf('closed'), 'it is not on the page')
  const reference = talk.hold('a')
  talk.offer('a', { mention: '@"/my n.md"', label: 'Plan' })
  talk.offer('a', { mention: '@"/my n.md"', label: 'Plan' })
  talk.quote('a', 'this')
  assert.equal(rows[0]!.draft, 'see @"/my n.md" [this]')
  reference.release()
})

test('a conversation the user has chosen stays beside the note until the note has another one', () => {
  const { talk: { chosen } } = dsh([])
  chosen.choose('/a.md', undefined, { session: 's' })
  assert.deepEqual(chosen.targetOf('/a.md', undefined), { session: 's' })
  // It was sent comments meanwhile.
  assert.equal(chosen.targetOf('/a.md', 'other'), undefined)
  chosen.choose('/b.md', 'x', { workspace: 'w' })
  assert.deepEqual([chosen.targetOf('/a.md', undefined), chosen.targetOf('/b.md', 'x')], [{ session: 's' }, { workspace: 'w' }])
  chosen.choose('/b.md', 'x', { session: 'x' })
  assert.equal(chosen.targetOf('/b.md', 'x'), undefined)
  // The choice was for as long as it had this one, and not for when it has it again.
  chosen.choose('/b.md', 'x', { session: 'y' })
  chosen.settle('/b.md', 'x')
  assert.deepEqual(chosen.targetOf('/b.md', 'x'), { session: 'y' })
  chosen.settle('/b.md', 'y')
  assert.equal(chosen.targetOf('/b.md', 'x'), undefined)
})

test('a conversation that cannot be shown is not opened, and says why', async () => {
  const { talk, done } = dsh([{ id: 'archived', archived: true }])
  await assert.rejects(talk.open('archived'), reasonOf('archived'))
  await assert.rejects(talk.open('gone'), reasonOf('missing'))
  assert.deepEqual(done, [])
})

test('what goes on over a note is known by its path, also after it was moved', () => {
  const { talk } = dsh([])
  const { chosen, followed, sends } = talk
  chosen.choose('/lib/Work/a.md', undefined, { session: 's' })
  talk.follow('/lib/Work/a.md', 's')
  talk.move(path => path.replace('/lib/Work/', '/lib/Done/'))
  assert.deepEqual([chosen.targetOf('/lib/Work/a.md', undefined), chosen.targetOf('/lib/Done/a.md', undefined), followed.of('/lib/Done/a.md')], [undefined, { session: 's' }, ['s']])
  sends.put('/a.md', { isGoing: true })
  assert.deepEqual([sends.of('/a.md'), sends.of('/b.md')], [{ isGoing: true }, undefined])
  sends.put('/a.md', undefined)
  assert.equal(sends.of('/a.md'), undefined)
  talk.drop('/lib/Done/a.md')
  assert.deepEqual([chosen.of('/lib/Done/a.md'), followed.of('/lib/Done/a.md')], [undefined, undefined])
})

test('a message whose answer got lost is not there twice when the user sends it again', async () => {
  const { talk, done, rows } = dsh([{ id: 'a', silent: 1 }])
  const send = (text: string, target: Parameters<Talk['send']>[0] = { session: 'a' }): Promise<string> => talk.send(target, { text, name: 'name' })
  await assert.rejects(send('one'), /no answer/)
  await send('one')
  assert.deepEqual(done, ['queue a: one'])
  // It has got there now, and saying the same again is something new.
  await send('one')
  rows[0]!.silent = 1
  await assert.rejects(send('two'), /no answer/)
  await send('three')
  assert.deepEqual(done.splice(0), ['queue a: one', 'queue a: one', 'queue a: two', 'queue a: three'])

  // The note is called something else by now.
  const about = (title: string): Promise<string> => talk.send({ session: 'a' }, { text: `write it (${title})`, same: 'write it', name: 'name' })
  rows[0]!.silent = 1
  await assert.rejects(about(''), /no answer/)
  await about('Plan')
  assert.deepEqual(done.splice(0), ['queue a: write it ()'])

  // Neither is a new conversation that was started for it.
  const create = dsh([])
  create.services.sessions.create = async () => {
    create.rows.push({ id: `new${create.rows.length}`, silent: 1 })
    return create.rows.at(-1)!.id
  }
  await assert.rejects(create.talk.send({ workspace: 'w' }, { text: 'x', name: 'name' }), /no answer/)
  assert.equal(await create.talk.send({ workspace: 'w' }, { text: 'x', name: 'name' }), 'new0')
  assert.deepEqual(create.done, ['queue new0: x', 'rename new0: name'])
})

test('a workspace that is gone is not where a new conversation starts', async () => {
  const it = dsh([{ id: 'a', updatedAt: 1, workspace: 'v' }], TWO)
  assert.deepEqual([{ session: 'a' }, { session: 'b' }, { workspace: 'w' }, { workspace: 'gone' }, { workspace: undefined }].map(target => isThere(target, ...state(it))), [true, false, true, false, true])
  await it.talk.send({ workspace: 'gone' }, { text: 'x', name: 'name' })
  assert.equal(it.done[0], 'create new1 in v')
})

test('a message on its way knows where its note has gone, and nothing else is sent about that meanwhile', () => {
  const { talk } = dsh([])
  const sending = talk.begin('/lib/Work/a.md')!
  assert.equal(talk.begin('/lib/Work/a.md'), undefined)
  talk.move(path => path.replace('/lib/Work/', '/lib/Done/'))
  assert.deepEqual([sending.id, talk.begin('/lib/Done/a.md'), talk.isAbout('/lib/Done/a.md'), talk.isAbout('/lib/Work/a.md')], ['/lib/Done/a.md', undefined, true, false])
  talk.finish(sending, 'no answer')
  assert.deepEqual([...talk.sends.getSnapshot()], [['/lib/Done/a.md', { isGoing: false, failure: 'no answer' }]])
  talk.finish(talk.begin('/lib/Done/a.md')!)
  assert.equal(talk.isAbout('/lib/Done/a.md'), false)
})

test('several conversations can be at work for a note, and each is put away by itself', () => {
  const { talk } = dsh([])
  for (const session of ['x', 'y', 'x']) talk.follow('/a.md', session)
  assert.deepEqual(talk.followed.of('/a.md'), ['x', 'y'])
  talk.unfollow('/a.md', 'y')
  assert.equal(talk.isAbout('/a.md'), true)
  talk.unfollow('/a.md', 'x')
  talk.unfollow('/a.md', 'x')
  assert.equal(talk.isAbout('/a.md'), false)
})

test('dsh is told of what the user has read, as long as it has that as unread', () => {
  const { talk } = dsh([])
  const [unread, told] = [new Map([['x', { completionUnread: true }], ['y', { completionUnread: false }]]), [] as unknown[]]
  talk.read('x')
  talk.unread = {
    getSnapshot: () => unread,
    subscribe: () => () => {},
    mark: async (...mark) => {
      told.push(mark)
      throw new Error('no answer')
    },
  }
  // That they are done with it here does not say that they have read it.
  talk.follow('/a.md', 'x')
  talk.leave('/a.md', 'x')
  assert.deepEqual(told, [])
  for (const session of ['x', 'y', 'gone']) talk.read(session)
  assert.deepEqual(told, [['x', false]])
})

test('once the user is done with a conversation, the next message starts another one, unless they have chosen where it goes', () => {
  const { talk } = dsh([])
  const sent = (session: string): void => {
    talk.chosen.sentTo('/a.md', undefined, session)
    talk.follow('/a.md', session)
  }
  sent('x')
  talk.leave('/a.md', 'x')
  assert.deepEqual([talk.isAbout('/a.md'), talk.chosen.targetOf('/a.md', undefined)], [false, undefined])
  sent('x')
  sent('y')
  talk.leave('/a.md', 'x')
  assert.deepEqual([talk.followed.of('/a.md'), talk.chosen.targetOf('/a.md', undefined)], [['y'], { session: 'y' }])
})

test('a note is told about a conversation that was sent something, and not about one that is only chosen', () => {
  const { talk: { chosen } } = dsh([])
  chosen.choose('/a.md', 'x', { session: 'y' })
  assert.equal(chosen.isSent('/a.md', 'y'), false)
  chosen.sentTo('/a.md', 'x', 'z')
  assert.deepEqual([chosen.targetOf('/a.md', 'x'), chosen.isSent('/a.md', 'z'), chosen.isSent('/a.md', 'y')], [{ session: 'z' }, true, false])
  chosen.sentTo('/a.md', 'x', 'x')
  assert.equal(chosen.of('/a.md'), undefined)
})

test('what the browser has from the version before is still understood', () => {
  // As 0.3.3 has written it.
  const stored: Partial<Record<string, string>> = {
    'agent-notes.chosen': '[["/a.md",{"target":{"session":"new"},"insteadOf":"old","isSent":true}],["/b.md",{"target":{"workspace":"w"}}]]',
    'agent-notes.followed': '[["/a.md",["new"]]]',
  }
  const before = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: (key: string) => stored[key] ?? null, setItem: () => {} } })
  const { talk: { chosen, followed } } = dsh([])
  if (before === undefined) Reflect.deleteProperty(globalThis, 'sessionStorage')
  else Object.defineProperty(globalThis, 'sessionStorage', before)
  assert.deepEqual([chosen.targetOf('/a.md', 'old'), chosen.isSent('/a.md', 'new'), chosen.targetOf('/b.md', undefined), followed.of('/a.md')], [{ session: 'new' }, true, { workspace: 'w' }, ['new']])
})

test('the same words are a new message once another one has got there', async () => {
  const { talk, done, rows } = dsh([{ id: 'a', silent: 1 }])
  const send = (text: string, target: Parameters<Talk['send']>[0] = { session: 'a' }): Promise<string> => talk.send(target, { text, name: 'name' })
  await assert.rejects(send('go on'), /no answer/)
  await send('something else')
  await send('go on')
  assert.deepEqual(done.splice(0), ['queue a: go on', 'queue a: something else', 'queue a: go on'])
  // Also when it was to start a new conversation.
  rows.push({ id: 'b' })
  rows[1]!.refuses = { code: 'x', message: 'refused' }
  await assert.rejects(send('hello', { session: 'b' }), /refused/)
  await send('to another one')
  delete rows[1]!.refuses
  await send('hello', { session: 'b' })
  assert.deepEqual(done, ['queue a: to another one', 'queue b: hello'])
})

test('an agent waits for the user until it has an answer, or goes on without one', () => {
  const question = (state: string, more = {}): Parameters<typeof waitingIn>[0] => ({ kind: 'question', getSnapshot: () => ({ state }), ...more })
  assert.deepEqual([undefined, { kind: 'approval' }, question('open'), question('continued'), question('open', { review: [] }), { kind: 'plan-review' }].map(waitingIn), [undefined, 'here', 'here', undefined, undefined, 'there'])
})
