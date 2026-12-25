/** Which conversation a message about a note goes to, what gets there, and that a failure says what the user can do. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { WorkspaceSnapshot } from '@deepseek-ai/dsh-api-workspace-controller/client'
import { ignoredIn } from '../packages/md-comments/src/client/ignored.ts'
import { mentionOf, outboundFor } from '../src/client/message.ts'
import { noteCall } from '../src/client/note-call.ts'
import { Talk, TalkError, askersOf, conversationsOf, isThere, isWithoutTools, rootOf, stateOf, targetFor, waitingIn, workspaceFor, type Services } from '../src/client/talk.ts'
import type { Thread } from '../src/shared.ts'

interface Row { id: string; blank?: boolean; running?: boolean; origin?: string; updatedAt?: number; workspace?: string; archived?: boolean; draft?: string; removed?: boolean; openState?: string; silent?: number; children?: string[]; parked?: string; projectionValues?: object; preset?: string; refuses?: { code: string; message: string; details?: unknown } }

/** As much of dsh as conversations with notes need, with the rules it has for them. */
function dsh(rows: Row[], workspaces: { id: string; path: string; title?: string }[] = [{ id: 'w', path: '/w' }]) {
  let phase = 'ready'
  const listeners = new Set<() => void>()
  const done: string[] = []
  const held = new Map<string, number>()
  const requests = new Set<string>()
  /** Ways of working the user can choose from. */
  const presets = new Set(['standard', 'ptc'])
  /** Why no conversation can be started. */
  const trouble: { with?: Error } = {}
  const sessions = {
    list: {
      getSnapshot: () => ({ phase, ids: rows.map(({ id }) => id), byId: Object.fromEntries(rows.map(row => [row.id, { displayTitle: `about ${row.id}`, blank: false, running: false, updatedAt: 0, cwd: workspaces.find(({ id }) => id === (row.workspace ?? 'w'))?.path, ...row }])), projectionsBySession: Object.fromEntries(rows.map(({ id, children, parked }) => [id, { values: { ...children && { subagentCatalog: children.map(id => ({ id })) }, ...parked !== undefined && { inbox: { 'next-step': [{ source: { kind: parked } }], 'next-turn': [] } } } }])) }) as unknown as SessionListState,
      subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    },
    create: async ({ workspaceId, agentPreset }: { workspaceId: string; agentPreset?: string }) => {
      if (trouble.with !== undefined) {
        done.push('create fails')
        throw trouble.with
      }
      if (agentPreset !== undefined && !presets.has(agentPreset)) throw Object.assign(new Error('no such preset'), { rpcError: { code: 'agent-preset/not-found' } })
      const id = `new${rows.length}`
      rows.push({ id, blank: true, workspace: workspaceId, ...agentPreset === undefined ? {} : { preset: agentPreset } })
      done.push(`create ${id} in ${workspaceId}`)
      return id
    },
    retain: (id: string) => {
      held.set(id, (held.get(id) ?? 0) + 1)
      const row = rows.find(row => row.id === id)!
      const session = {
        getSnapshot: () => ({ removed: row.removed ?? false, openState: row.openState ?? 'open', running: row.running ?? false }),
        prompt: async (parts: ({ type: 'text'; text: string } | { type: 'image'; name: string })[], mode: string, _signal: undefined, request: string) => {
          if (row.refuses !== undefined) return { ok: false, error: row.refuses }
          // Its answer to a message can get lost, and it takes the same one only once.
          const isLost = (row.silent ?? 0) > 0
          row.silent = Math.max(0, (row.silent ?? 0) - 1)
          if (requests.has(request)) return { ok: true, value: { accepted: true } }
          requests.add(request)
          row.blank = false
          done.push(`${mode} ${id}: ${parts.map(part => part.type === 'text' ? part.text : `[${part.name}]`).join(' ')}`)
          return isLost ? { ok: false, error: { code: 'transport', message: 'no answer', details: {} } } : { ok: true, value: { accepted: true } }
        },
        cancel: async () => {
          if (row.refuses !== undefined) return { ok: false, error: row.refuses }
          done.push(`cancel ${id}`)
          return { ok: true, value: undefined }
        },
        rename: async (name: string) => { done.push(`rename ${id}: ${name}`) },
      }
      return { sessionId: id, ready: Promise.resolve({ session }), release: () => { held.set(id, held.get(id)! - 1) } }
    },
    using: async (id: string, _options: unknown, run: (reference: unknown) => Promise<unknown>) => {
      const reference = sessions.retain(id)
      try { return await run(reference) } finally { reference.release() }
    },
    binding: (id: string) => (held.get(id) ?? 0) > 0 ? { ctx: id } : undefined,
  }
  const services = {
    sessions,
    workspaces: {
      list: {
        getSnapshot: () => ({ phase, items: workspaces.map(({ id, path, title = id }) => ({ workspaceId: id, path, title, sessionIds: rows.filter(({ workspace = 'w' }) => workspace === id).map(({ id }) => id) })), archivedSessionIds: rows.filter(({ archived }) => archived).map(({ id }) => id) }) as unknown as WorkspaceSnapshot,
        subscribe: sessions.list.subscribe,
      },
      initializeDefault: async () => undefined,
    },
    conversation: {
      input: {
        for: (id: string) => {
          const row = rows.find(row => row.id === id)!
          return {
            state: { getSnapshot: () => ({ draft: row.draft ?? '' }) },
            addReferences: ([{ clipboardText }]: [{ clipboardText: string }]) => { row.draft = `${row.draft ?? ''}${clipboardText} `; return true },
            insertQuote: (text: string) => { row.draft = `${row.draft ?? ''}[${text}]`; return true },
            focus: () => { done.push(`focus ${id}`) },
          }
        },
      },
    },
    uiSession: { pendingInteractions: { getSnapshot: () => new Map(), subscribe: () => () => {} } },
    uiWorkspace: { openSession: (id: string) => { done.push(`open ${id}`) } },
  }
  return { talk: new Talk(services as unknown as Services), services, rows, presets, trouble, done, held, become: (next: string) => { phase = next; for (const listener of [...listeners]) listener() } }
}
const state = ({ services }: ReturnType<typeof dsh>): [SessionListState, WorkspaceSnapshot] => [services.sessions.list.getSnapshot(), services.workspaces.list.getSnapshot()]
const TWO = [{ id: 'w', path: '/w' }, { id: 'v', path: '/v' }]
const reasonOf = (reason: string) => (error: unknown): boolean => error instanceof TalkError && error.reason === reason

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

test('an answer goes to the conversation that has asked, before others that have', () => {
  const asked = (id: string, session: string, at: number, reply?: string, resolved?: true): Thread => ({
    id, messages: [{ by: 'agent', at, text: '?', session, outcome: 'question' }, ...reply === undefined ? [] : [{ by: 'user' as const, at: at + 1, text: reply }]], sent: { session, messages: 1 }, ...resolved && { resolved },
  })
  const said = (id: string, session?: string): Thread => ({ id, messages: [{ by: 'user', at: 9, text: 'x' }], ...session !== undefined && { sent: { session, messages: 1 } } })
  assert.deepEqual(askersOf([asked('1', 'old', 1), asked('2', 'new', 5)]), ['new', 'old'])
  assert.deepEqual(askersOf([asked('1', 'old', 1, 'yes'), asked('2', 'new', 5), asked('3', 'old', 7)]), ['old', 'new'])
  // What the user has begun by themselves says nothing about where the next message goes, and what they have closed waits for nothing.
  assert.deepEqual(askersOf([said('1', 's'), said('2'), asked('3', 'a', 1, 'yes', true)]), ['a'])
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

test('the workspace of an agent\'s note is in its path', () => {
  assert.equal(rootOf('/a/b/.dsh/notes/plan.md'), '/a/b')
  assert.equal(rootOf('C:\\a\\.dsh\\notes\\plan.md'), 'C:\\a')
  assert.equal(rootOf('/home/me/notes/plan.md'), undefined)
})

const PNG = { id: 'p', name: 'chart.png', mediaType: 'image/png', data: 'AAAA' } as const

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
  assert.throws(() => { talk.offer('a', { path: '/n.md', title: 'Plan' }) }, reasonOf('closed'), 'it is not on the page')
  const reference = talk.hold('a')
  talk.offer('a', { path: '/my n.md', title: 'Plan' })
  talk.offer('a', { path: '/my n.md', title: 'Plan' })
  talk.quote('a', { passage: 'this', heading: 'Steps' })
  assert.equal(rows[0]!.draft, `see ${mentionOf('/my n.md')} [this\n\n— Steps]`)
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
  const about = (title: string): Promise<string> => talk.send({ session: 'a' }, { ...outboundFor({ path: '/notes/a.md', title, threads: [], text: 'write it' }, key => key), name: 'name' })
  rows[0]!.silent = 1
  await assert.rejects(about(''), /no answer/)
  await about('Plan')
  assert.deepEqual(done.splice(0), ['queue a: @/notes/a.md write it'])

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
  assert.deepEqual([sending.path, talk.begin('/lib/Done/a.md'), talk.isAbout('/lib/Done/a.md'), talk.isAbout('/lib/Work/a.md')], ['/lib/Done/a.md', undefined, true, false])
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

test('a note is told about a conversation that was sent something, and not about one that is only chosen', () => {
  const { talk: { chosen } } = dsh([])
  chosen.choose('/a.md', 'x', { session: 'y' })
  assert.equal(chosen.isSent('/a.md', 'y'), false)
  chosen.sentTo('/a.md', 'x', 'z')
  assert.deepEqual([chosen.targetOf('/a.md', 'x'), chosen.isSent('/a.md', 'z'), chosen.isSent('/a.md', 'y')], [{ session: 'z' }, true, false])
  chosen.sentTo('/a.md', 'x', 'x')
  assert.equal(chosen.of('/a.md'), undefined)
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
