/** Which changes of agents are for comments, and so can be seen and taken back. All others are what the user has asked for. */
import assert from 'node:assert/strict'
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { startComments } from '../../../test-setup/comments.ts'
import { marginFile } from '../disk/margin.ts'

const PLAN = '# Plan\n\nWatch it for a week.\n\nThen go.\n'
/** What an agent does with a command, or a model with a tool of its own: nobody tells dsh. */
const inPlace = async (path: string, from: string, to: string): Promise<void> => { await writeFile(path, (await readFile(path, 'utf8')).replace(from, to)) }

/** One of the user's notes, with a comment on it that nobody has got yet. */
async function commented() {
  const host = await startComments()
  const path = await host.mine('plan.md', PLAN)
  const { id } = await host.change(path, { kind: 'add', text: 'sooner' })
  await host.agent.read(path)
  return {
    ...host, path, id: id!,
    /** Wait until the note would say this without the changes. */
    is: async (expected: string | undefined, message?: string): Promise<void> => { assert.equal(await host.before(path, before => before === expected), expected, message) },
    accept: async (): Promise<void> => {
      await host.change(path, { kind: 'accept', version: (await host.open(path)).version })
      for (const { id, messages } of (await host.margin(path)).threads) if (messages.at(-1)!.outcome === 'changed') await host.change(path, { kind: 'resolve', id, resolved: true })
    },
  }
}

test('what the user asks for without a comment is not marked, whatever the note said before', async () => {
  const { agent, before, mine, row } = await startComments()
  const path = await mine('new.md', '# 灰度发布方案\n')
  const done = await agent.hears(`@${path} 帮我补充内容`)
  await agent.read(path)
  await agent.call('note_write', { path, content: '# 灰度发布方案\n\n先放 10%。\n' })
  await inPlace(path, '10%', '5%')
  assert.equal(await before(path), undefined)
  done()
  await agent.hears('再短一点')
  assert.equal(await before(path), undefined)
  assert.equal((await row(path))?.changed, undefined)
})

test('a comment that is sent makes a change, with any tool and also when the turn is stopped, and what comes later does not', async () => {
  const { agent, is, path, send, type } = await commented()
  const done = await send(path)
  await is(undefined)
  await inPlace(path, 'a week', 'three days')
  // The page can look before the turn is over.
  await is(PLAN)
  await agent.read(path)
  await agent.edit(path, 'Then go.', 'Then go slowly.')
  await is(PLAN)
  await inPlace(path, 'slowly', 'very slowly')
  done()
  await is(PLAN)
  await type(path, '# My plan\n\nWatch it for three days.\n\nThen go very slowly.\n')
  await is(PLAN.replace('# Plan', '# My plan'))
  await inPlace(path, '# My plan', '# Our plan')
  await is(PLAN.replace('# Plan', '# Our plan'))
})

test('a message that was left when its turn was stopped still counts once an agent gets it', async () => {
  const { agent, id, is, margin, path, send } = await commented()
  const done = await send(path)
  done()
  await is(undefined)
  assert.equal((await margin(path)).threads[0]!.id, id)
  // It is with that conversation, and the next message there goes on with it, with or without the name of the note.
  const later = await agent.hears('go on')
  await agent.edit(path, 'a week', 'three days')
  later()
  await is(PLAN)
})

test('after the user has accepted it, only another comment counts, and each time', async () => {
  const { accept, agent, change, id, is, path, send } = await commented()
  let done = await send(path)
  await agent.edit(path, 'a week', 'three days')
  await agent.comment('reply', path, { id, outcome: 'changed', text: 'done' })
  // The same conversation goes on, and the comment is still open.
  done()
  done = await agent.hears('even shorter')
  await inPlace(path, 'three days', 'a day')
  done()
  await is(PLAN)

  await accept()
  await is(undefined)
  done = await agent.hears('and slowly')
  await agent.read(path)
  await agent.edit(path, 'Then go.', 'Then go slowly.')
  done()
  await is(undefined, 'nobody has commented on that')

  for (const [from, to] of [['a day', 'two days'], ['two days', 'an hour']] as const) {
    const said = await readFile(path, 'utf8')
    const { id } = await change(path, { kind: 'add', text: `make it ${to}` })
    done = await send(path)
    if (to === 'an hour') await inPlace(path, from, to)
    else await agent.edit(path, from, to)
    await agent.comment('reply', path, { id, outcome: 'changed', text: 'done' })
    done()
    await is(said, to)
    await accept()
    await is(undefined)
  }
})

test('an agent goes on from what the user has accepted while it was at work', async () => {
  const { accept, agent, is, path, send } = await commented()
  const done = await send(path)
  await inPlace(path, 'a week', 'three days')
  await is(PLAN)
  await accept()
  await is(undefined)
  await inPlace(path, 'Then go.', 'Then go slowly.')
  await is(PLAN.replace('a week', 'three days'))
  await agent.read(path)
  await agent.edit(path, 'slowly', 'at once')
  done()
  await is(PLAN.replace('a week', 'three days'))
})

test('what is asked for without a comment leaves what was changed for comments to be seen', async () => {
  const { agent, before, is, path, send, session, type } = await commented()
  const done = await send(path)
  await agent.edit(path, 'a week', 'three days')
  done()
  const other = session('b')
  const others = await other.hears('write it anew')
  await other.read(path)
  await other.edit(path, 'Then go.', 'Then go slowly.')
  await is(PLAN.replace('Then go.', 'Then go slowly.'))
  // It writes over the very words, and then over everything.
  await other.edit(path, 'Watch it for three days.', 'Look at it for some days.')
  await is(PLAN.replace('Watch', 'Look at').replace('Then go.', 'Then go slowly.'))
  others()
  await other.call('note_write', { path, content: 'All is new.\n' })
  await inPlace(path, 'All is', 'Everything is')
  assert.match(await before(path) ?? '', /for a week\./)
  // Unlike the user, who decides with what they write.
  await type(path, 'All mine.\n')
  await is(undefined)
})

test('another conversation that changes the note meanwhile does so for itself', async () => {
  const { agent, is, path, send, session } = await commented()
  const done = await send(path)
  const other = session('b')
  await other.hears('a word on who does it')
  await other.read(path)
  await other.edit(path, 'Then go.', 'Then Ann goes.')
  await is(undefined)
  await agent.read(path)
  await agent.edit(path, 'a week', 'three days')
  await is(PLAN.replace('Then go.', 'Then Ann goes.'))
  done()
  await is(PLAN.replace('Then go.', 'Then Ann goes.'))
})

test('subagents work for the conversation that has started them, also when its own turn is over', async () => {
  const { agent, is, path, send, session } = await commented()
  const done = await send(path)
  const child = session('child', { origin: 'subagent', parentSession: 'a' })
  const childDone = await child.hears('make it three days', 'agent-message')
  done()
  const grandchild = session('grandchild', { origin: 'subagent', parentSession: 'child' })
  const grandchildDone = await grandchild.hears('and slowly', 'agent-message')
  childDone()
  await grandchild.read(path)
  await grandchild.edit(path, 'a week', 'three days')
  await inPlace(path, 'Then go.', 'Then go slowly.')
  grandchildDone()
  await is(PLAN)
  // Its own turn goes on from what they have done.
  const again = await agent.hears('It is done.', 'subagent-settled')
  await agent.read(path)
  await agent.edit(path, 'three days', 'four days')
  again()
  await is(PLAN)
  // One beside it is a conversation of its own.
  const side = session('side', { origin: 'side', parentSession: 'a' })
  await side.hears('write it')
  await side.read(path)
  await side.edit(path, '# Plan', '# The plan')
  await is(PLAN.replace('# Plan', '# The plan'))
})

test('a conversation that takes the place of another has got its comments', async () => {
  const { is, path, send, session } = await commented()
  const done = await send(path)
  done()
  const next = session('next', { origin: 'rewind', parentSession: 'a' })
  await next.hears('make it a day')
  await next.read(path)
  await next.edit(path, 'a week', 'a day')
  await is(PLAN)
})

test('what an agent asks by itself is no comment, and what the user answers is', async () => {
  const { agent, before, change, margin, send } = await startComments()
  const { path } = await agent.write('plan', PLAN)
  const { id } = await agent.comment('ask', path, { text: 'Who does it?', options: ['Ann', 'Ben'] })
  let done = await agent.hears('add how to go back')
  await agent.edit(path, 'Then go.', 'Then go.\n\nGo back when it fails.')
  done()
  assert.equal(await before(path), undefined)
  assert.equal((await margin(path)).threads.length, 1)

  const said = await readFile(path, 'utf8')
  await change(path, { kind: 'reply', id: id!, text: 'Ann' })
  done = await send(path)
  await inPlace(path, 'Then go.', 'Then Ann goes.')
  done()
  assert.equal(await before(path, before => before === said), said)
})

test('a comment that stays open when the user accepts all changes counts again from the next reply on', async () => {
  for (const outcome of ['declined', 'question'] as const) {
    const { accept, agent, change, id, is, path, send } = await commented()
    const { id: other } = await change(path, { kind: 'add', text: 'name who does it' })
    let done = await send(path)
    await agent.edit(path, 'a week', 'three days')
    await agent.comment('reply', path, { id, outcome: 'changed', text: 'done' })
    await agent.comment('reply', path, { id: other!, outcome, text: 'nobody is named anywhere' })
    done()
    await is(PLAN)
    await accept()
    await is(undefined)
    done = await agent.hears('add a line on how to go back')
    await agent.edit(path, 'Then go.', 'Then go.\n\nGo back when it fails.')
    done()
    await is(undefined, outcome)

    const said = await readFile(path, 'utf8')
    await change(path, { kind: 'reply', id: other!, text: 'Ann' })
    done = await send(path)
    await agent.edit(path, 'Then go.', 'Then Ann goes.')
    done()
    await is(said, outcome)
    done = await agent.hears('and slowly')
    await inPlace(path, 'Ann goes', 'Ann goes slowly')
    done()
    await is(said, outcome)
  }
})

test('a comment that nobody has answered yet counts on after the user has accepted what there is', async () => {
  const { accept, agent, is, path, send } = await commented()
  let done = await send(path)
  await agent.edit(path, 'a week', 'three days')
  await is(PLAN)
  await accept()
  done()
  await is(undefined)
  done = await agent.hears('go on with it')
  await agent.edit(path, 'Then go.', 'Then go slowly.')
  done()
  await is(PLAN.replace('a week', 'three days'))
})

test('what the user has seen changed can be taken back when dsh stops halfway, and looking again writes nothing', async () => {
  const { base, is, margin, path, send } = await commented()
  await send(path)
  await inPlace(path, 'a week', 'three days')
  await is(PLAN)
  const written = (await stat(marginFile(path))).mtimeMs
  for (let times = 0; times < 3; times += 1) assert.equal((await margin(path)).before, PLAN)
  assert.equal((await stat(marginFile(path))).mtimeMs, written)

  const { before } = await startComments(base)
  assert.equal(await before(path), PLAN)
})

test('what was changed halfway is put down when the plugin goes, though nobody has looked', async () => {
  const { base, ctx, path, send } = await commented()
  await send(path)
  await inPlace(path, 'a week', 'three days')
  await ctx.fiber.dispose()
  const { before, type } = await startComments(base)
  assert.equal(await before(path), PLAN)
  // The user goes on.
  await type(path, PLAN.replace('a week', 'three days').replace('# Plan', '# My plan'))
  assert.equal(await before(path), PLAN.replace('# Plan', '# My plan'))
})

test('a turn that had begun before the plugin was there ends like any other', async () => {
  for (const isTold of [false, true]) {
    const { base, ctx, path, send } = await commented()
    await send(path)
    await ctx.fiber.dispose()
    const later = await startComments(base)
    // The agent looks at the comments again, or the user has another one in the middle of the turn.
    if (isTold) {
      await later.change(path, { kind: 'add', text: 'and slowly' })
      await later.send(path, 'a', '', true)
    } else await later.agent.comment('list', path)
    await inPlace(path, 'a week', 'three days')
    later.agent.stops()
    assert.equal(await later.before(path, before => before === PLAN), PLAN)
    // The user changes it with another editor.
    await inPlace(path, 'Then go.', 'Then go slowly.')
    const mine = PLAN.replace('Then go.', 'Then go slowly.')
    assert.equal(await later.before(path, before => before === mine), mine)
  }
})

test('a conversation goes on with what its subagents have answered, also when dsh was closed since', async () => {
  const { base, id, is, margin, path, send, session } = await commented()
  const done = await send(path)
  const child = session('child', { origin: 'subagent', parentSession: 'a' })
  const grandchild = session('grandchild', { origin: 'subagent', parentSession: 'child' })
  const ends = [await child.hears('make it three days', 'agent-message'), await grandchild.hears('do it', 'agent-message'), done]
  await grandchild.read(path)
  await grandchild.edit(path, 'a week', 'three days')
  await grandchild.comment('reply', path, { id, outcome: 'changed', text: 'done' })
  for (const end of ends) end()
  await is(PLAN)
  // The one the user can open.
  assert.equal((await margin(path)).threads[0]!.sent!.session, 'a')

  const later = await startComments(base)
  await later.agent.hears('and slowly')
  await later.agent.read(path)
  await later.agent.edit(path, 'Then go.', 'Then go slowly.')
  assert.equal(await later.before(path), PLAN)
})

test('comments go on with the conversation that takes the place of theirs, each time and also when dsh was closed in between', async () => {
  const { base, is, margin, path, send, session } = await commented()
  const done = await send(path)
  done()
  const next = session('next', { origin: 'rewind', parentSession: 'a' })
  const nextDone = await next.hears('make it a day')
  assert.equal((await margin(path)).threads[0]!.sent!.session, 'next')
  await next.read(path)
  await next.edit(path, 'a week', 'a day')
  nextDone()
  await is(PLAN)

  const later = await startComments(base)
  const last = later.session('last', { origin: 'rewind', parentSession: 'next' })
  await last.hears('make it an hour')
  assert.equal((await later.margin(path)).threads[0]!.sent!.session, 'last')
  await last.read(path)
  await last.edit(path, 'Then go.', 'Then go slowly.')
  assert.equal(await later.before(path), PLAN)
})

test('an agent that is told to look at the comments has got them, and one that finds none has not', async () => {
  const { agent, id, is, path } = await commented()
  const done = await agent.hears('Work through my comments.')
  await agent.comment('list', path)
  await agent.edit(path, 'a week', 'three days')
  await agent.comment('reply', path, { id, outcome: 'changed', text: 'done' })
  done()
  await is(PLAN)

  const { path: other } = await agent.write('other', 'one two')
  await agent.comment('list', other)
  await agent.edit(other, 'two', '2')
  await is(PLAN)
})

test('a note that goes elsewhere meanwhile is still the one that is worked on', async () => {
  const { agent, before, change, library, path, send } = await commented()
  await mkdir(join(library, 'Work'))
  const done = await send(path)
  await agent.manage('move', { path, folder: 'Work' })
  await agent.manage('rename_folder', { folder: 'Work', name: 'Job' })
  const now = join(library, 'Job/plan.md')
  await inPlace(now, 'a week', 'three days')
  done()
  assert.equal(await before(now, before => before === PLAN), PLAN)

  // One that is gone by the end does not come back.
  const { id } = await change(now, { kind: 'add', text: 'and this' })
  const again = await send(now)
  await rm(now)
  again()
  await assert.rejects(change(now, { kind: 'delete', id }), (error: { code?: string }) => error.code === 'ENOENT')
  await assert.rejects(readFile(now), (error: { code?: string }) => error.code === 'ENOENT')
})

test('a note whose pictures get other addresses on the way was not changed by an agent', async () => {
  const { agent, before, change, library, mine, send } = await startComments()
  await mkdir(join(library, 'Work'))
  await mkdir(join(library, '.assets'))
  await writeFile(join(library, '.assets/a.png'), Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'))
  const path = await mine('plan.md', `![](.assets/a.png)\r\n\r\n${PLAN}`)
  await change(path, { kind: 'add', text: 'sooner' })
  const done = await send(path)
  const { path: moved } = await agent.manage('move', { path, folder: 'Work' })
  assert.match(await readFile(moved!, 'utf8'), /^!\[\]\(\.\.\/\.assets\/a\.png\)\r\n/)
  assert.equal(await before(moved!), undefined)
  await inPlace(moved!, 'a week', 'three days')
  const { path: back } = await agent.manage('move', { path: moved!, folder: '' })
  done()
  assert.equal(await before(back!), `![](.assets/a.png)\n\n${PLAN}`)
})

test('nothing that goes wrong here keeps an agent from its work', async () => {
  const { agent, library } = await startComments()
  for (const path of [join(library, 'gone.md'), '/nowhere/plan.md', join(library, '../../secret.md')]) {
    const message = `@${path}\n\n> 批注 k3f1 · 全文\n>\n> 改短\n\n（共 1 条批注。请逐条处理，每条都用 note_comment 按编号答复：改好了用 changed，不改用 declined 并说明理由，需要我来定用 question。）`
    const done = await agent.hears(message)
    done()
  }
  assert.equal((await agent.list()).total, 0)
})
