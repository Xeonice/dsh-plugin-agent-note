/** The Host half as the page, agents and dsh's own file tools meet it. */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { recordOf } from '../src/record.ts'
import { passageIn } from '../src/thread-changes.ts'
import { setup } from './host.ts'
import { OTHER, PLAN, QUOTE, code, texts } from './world.ts'

const prepared = async () => {
  const host = await setup()
  await host.write('docs/plan.md', PLAN)
  await host.write('docs/other.md', OTHER)
  const add = async (path: string, text: string, quote?: string): Promise<string> =>
    (await host.change(path, { kind: 'add', text, ...quote === undefined ? {} : { passage: { ...passageIn(PLAN, quote), heading: 'Steps' } } })).id!
  return { ...host, add }
}

describe('the page', () => {
  it('reads and changes the comments on a file, by the path its tab has', async () => {
    const { at, read, change } = await prepared()
    const record = recordOf(at('docs/plan.md'))
    assert.deepEqual(await read('docs/plan.md'), { threads: [], record })
    const added = await change('docs/plan.md', { kind: 'add', text: 'Why first?', passage: passageIn(PLAN, QUOTE) })
    assert.deepEqual([added.record, added.threads.map(({ id, passage }) => [id, passage?.exact])], [record, [[added.id, QUOTE]]])
    assert.deepEqual(await read(at('docs/plan.md')), { threads: added.threads, record })
    assert.equal('id' in await change('docs/plan.md', { kind: 'resolve', id: added.id, resolved: true }), false)
    assert.equal((await read('docs/plan.md')).threads[0]!.resolved, true)
  })

  it('gets the comments on what a link leads to, kept beside that', async () => {
    const { at, read, add } = await prepared()
    await symlink(at('docs/plan.md'), at('link.md'))
    await add('link.md', 'through the link')
    const { threads, record } = await read('docs/plan.md')
    assert.deepEqual([texts({ threads }), record, existsSync(at('.link.md.comments'))], [['through the link'], recordOf(at('docs/plan.md')), false])
  })

  it('is told why there are none', async () => {
    const { base, at, write, request } = await prepared()
    await write('.dsh/notes/idea.md', 'Idea\n')
    await write('.dsh/notes/.trash/old.md', 'Old\n')
    await write('sub/.dsh/notes/deep.md', 'Deep\n')
    await write('text.txt', 'Text\n')
    await mkdir(at('folder.md'))
    const mine = join(base, 'home/data/dsh-plugin-agent-note/notes')
    await mkdir(mine, { recursive: true })
    await writeFile(join(mine, 'mine.md'), 'Mine\n')
    await writeFile(join(base, 'outside.md'), 'Outside\n')
    await symlink(join(base, 'outside.md'), at('out.md'))
    for (const method of ['GET', 'POST']) {
      const refusal = async (path: string, session = 's1') => {
        const { status, body } = await request(method, path, { session, ...method === 'POST' ? { body: { kind: 'add', text: 'x' } } : {} })
        return [status, body.code]
      }
      for (const path of ['.dsh/notes/idea.md', at('.dsh/notes/.trash/old.md'), 'sub/.dsh/notes/deep.md', join(mine, 'mine.md')]) assert.deepEqual(await refusal(path), [403, 'A_NOTE'], path)
      for (const path of [join(base, 'outside.md'), '../outside.md', 'out.md']) assert.deepEqual(await refusal(path), [403, 'OUTSIDE'], path)
      assert.deepEqual(await refusal('docs/nothing.md'), [404, 'FS_NOT_FOUND'])
      assert.deepEqual(await refusal('folder.md'), [415, 'FS_NOT_REGULAR_FILE'])
      assert.deepEqual(await refusal('text.txt'), [415, 'NOT_MARKDOWN'])
      assert.deepEqual(await refusal('docs/plan.md', 'unknown'), [404, 'NO_SESSION'])
    }
    assert.equal(existsSync(at('.dsh/notes/.idea.md.comments')), false)
  })

  it('gets the comments on what is no note, though it lies among them', async () => {
    const { write, read, change } = await prepared()
    // By its name or its folder, the notes plugin would not take any of them for a note.
    for (const path of ['.dsh/notes/list.markdown', 'sub/.dsh/notes/list.markdown', '.dsh/notes/my plan.md', '.dsh/notes/plan (v2).md', '.dsh/notes/more/plan.md']) {
      await write(path, 'List\n')
      await change(path, { kind: 'add', text: 'on the list' })
      assert.deepEqual(texts(await read(path)), ['on the list'], path)
    }
  })

  it('is told about notes also where their folder is a link', async () => {
    const { at, write, request } = await prepared()
    await write('kept/idea.md', 'Idea\n')
    await mkdir(at('.dsh'))
    await symlink(at('kept'), at('.dsh/notes'))
    for (const path of ['.dsh/notes/idea.md', 'kept/idea.md']) assert.equal((await request('GET', path)).body.code, 'A_NOTE', path)
    for (const path of ['.dsh/notes/my idea.md', 'kept/more/idea.md']) {
      await write(path, 'Idea\n')
      assert.equal((await request('GET', path)).status, 200, path)
    }
  })

  it('cannot make anything else happen', async () => {
    const { peer, request, read } = await prepared()
    const refusal = async (...args: Parameters<typeof request>) => {
      const { status, body } = await request(...args)
      return [status, body.code]
    }
    for (const body of ['{', '[]x', '"add"', '{}', '{"kind":"explode"}', '{"kind":"add"}', '{"kind":"add","text":"x","passage":{}}', '{"kind":"attach"}', '{"kind":"refuse","from":{}}']) {
      assert.deepEqual(await refusal('POST', 'docs/plan.md', { body }), [400, 'BAD_REQUEST'], body)
    }
    assert.deepEqual(await refusal('POST', 'docs/plan.md', { body: { kind: 'add', text: ' ' } }), [400, 'EMPTY_COMMENT'])
    assert.deepEqual(await refusal('POST', 'docs/plan.md', { body: { kind: 'attach', from: '/etc/x.md' } }), [403, 'OUTSIDE'])
    assert.deepEqual(await refusal('DELETE', 'docs/plan.md'), [404, 'NO_ENDPOINT'])
    assert.deepEqual(await refusal('GET', 'docs/plan.md', { endpoint: 'other' }), [404, 'NO_ENDPOINT'])
    peer.principal.kind = 'viewer'
    assert.deepEqual(await refusal('GET', 'docs/plan.md'), [403, 'FORBIDDEN'])
    peer.principal.kind = 'owner'
    assert.deepEqual((await read('docs/plan.md')).threads, [])
  })

  it('is asked about comments that may belong to a file, and its answer counts', async () => {
    const { at, read, change, add } = await prepared()
    await add('docs/plan.md', 'on the plan', QUOTE)
    await writeFile(at('docs/release.md'), PLAN)
    await rm(at('docs/plan.md'))
    const stray = { from: at('docs/plan.md'), name: 'docs/plan.md', count: 1, isGone: true }
    assert.deepEqual((await read('docs/release.md')).stray, stray)
    const { threads, ...rest } = await change('docs/release.md', { kind: 'attach', from: stray.from })
    assert.deepEqual([texts({ threads }), rest], [['on the plan'], { record: recordOf(at('docs/release.md')) }])
  })
})

describe('md_comment', () => {
  it('lists the open comments, and whose turn it is', async () => {
    const { at, add, change, session, shown, tool } = await prepared()
    const [one, two, three] = [await add('docs/plan.md', 'Why first?', QUOTE), await add('docs/plan.md', 'Too long'), await add('docs/plan.md', 'closed')]
    await change('docs/plan.md', { kind: 'resolve', id: three, resolved: true })
    const { list, reply } = session('s1')
    assert.equal((await reply('docs/plan.md', two, 'Which part?', { outcome: 'question', options: ['Why', 'Risks'] })).left, 1)
    const value = await list('docs/plan.md')
    assert.deepEqual(value, {
      path: at('docs/plan.md'),
      left: 1,
      comments: [
        { id: one, passage: QUOTE, heading: 'Steps', turn: 'agent', messages: [{ by: 'user', text: 'Why first?' }] },
        { id: two, turn: 'user', messages: [{ by: 'user', text: 'Too long' }, { by: 'agent', text: 'Which part?', outcome: 'question', options: ['Why', 'Risks'] }] },
      ],
    })
    assert.equal(shown({ action: 'list' }, value), [
      '1 comment is waiting for your reply',
      `\nComment ${one}`, `On "Steps": ${QUOTE}`, 'User: Why first?',
      `\nComment ${two} (waiting for the user)`, 'On the whole file', 'User: Too long', 'Agent (question): Which part? [Why | Risks]',
    ].join('\n'))
    assert.deepEqual(tool().output.presentationMeta!({ action: 'list', path: 'docs/plan.md' }, value as never), { path: at('docs/plan.md'), left: 1 })
    assert.equal(tool().host, 'independent')
  })

  it('answers a comment, and says how many are left', async () => {
    const { add, session, read, shown } = await prepared()
    const [one, two] = [await add('docs/plan.md', 'one'), await add('docs/plan.md', 'two')]
    const { reply } = session('s1')
    const first = await reply('docs/plan.md', one, 'Changed.')
    assert.equal(shown({ action: 'reply' }, first), 'Replied. 1 comment is waiting for your reply')
    assert.equal(shown({ action: 'reply' }, await reply('docs/plan.md', two)), 'Replied. No comment is waiting for your reply')
    const [thread] = (await read('docs/plan.md')).threads
    assert.deepEqual(thread!.messages.map(({ by, text, session, outcome }) => ({ by, text, session, outcome })), [
      { by: 'user', text: 'one', session: undefined, outcome: undefined }, { by: 'agent', text: 'Changed.', session: 's1', outcome: 'changed' },
    ])
    assert.deepEqual(thread!.sent, { session: 's1', messages: 2 })
  })

  it('puts an answer before what the agent has not seen, which is still to be sent', async () => {
    const { add, change, session, read } = await prepared()
    const id = await add('docs/plan.md', 'one')
    const { list, reply } = session('s1')
    await change('docs/plan.md', { kind: 'reply', id, text: 'seen' })
    await list('docs/plan.md')
    await change('docs/plan.md', { kind: 'reply', id, text: 'not seen' })
    await reply('docs/plan.md', id, 'answer')
    const [thread] = (await read('docs/plan.md')).threads
    assert.deepEqual([thread!.messages.map(({ text }) => text), thread!.sent?.messages], [['one', 'seen', 'answer', 'not seen'], 3])
    // Another Session has not seen any of it.
    await change('docs/plan.md', { kind: 'reply', id, text: 'for all' })
    await session('s2').reply('docs/plan.md', id, 'from another')
    assert.deepEqual((await read('docs/plan.md')).threads[0]!.messages.map(({ text }) => text), ['one', 'seen', 'answer', 'from another', 'not seen', 'for all'])
  })

  it('remembers what was read when the file has another name since', async () => {
    const { at, add, change, session, read } = await prepared()
    const id = await add('docs/plan.md', 'one')
    await change('docs/plan.md', { kind: 'reply', id, text: 'seen' })
    const { list, reply } = session('s1')
    await list('docs/plan.md')
    await rename(at('docs/plan.md'), at('docs/release.md'))
    await reply('docs/release.md', id, 'answer')
    assert.deepEqual((await read('docs/release.md')).threads[0]!.messages.map(({ text }) => text), ['one', 'seen', 'answer'])
  })

  it('knows what was read of a comment also after it was read in a copy of the file', async () => {
    const { at, write, add, change, session, read } = await prepared()
    const id = await add('docs/plan.md', 'one')
    await write('copy/plan.md', PLAN)
    await writeFile(recordOf(at('copy/plan.md')), await readFile(recordOf(at('docs/plan.md'))))
    await change('docs/plan.md', { kind: 'reply', id, text: 'seen' })
    const { list, reply } = session('s1')
    for (const path of ['docs/plan.md', 'copy/plan.md']) await list(path)
    await reply('docs/plan.md', id, 'answer')
    assert.deepEqual((await read('docs/plan.md')).threads[0]!.messages.map(({ text }) => text), ['one', 'seen', 'answer'])
  })

  it('says where comments may be that are not here', async () => {
    const { at, add, session, shown } = await prepared()
    const id = await add('docs/plan.md', 'on the plan', QUOTE)
    await writeFile(at('docs/release.md'), PLAN)
    await rm(at('docs/plan.md'))
    const { list, reply } = session('s1')
    const value = await list('docs/release.md')
    assert.deepEqual(value, { path: at('docs/release.md'), comments: [], left: 0, elsewhere: 'docs/plan.md' })
    assert.match(shown({ action: 'list' }, value), /The comments on docs\/plan\.md may belong to this file\. Only the user can say so/)
    await assert.rejects(reply('docs/release.md', id), (error: { code?: string; message?: string }) => error.code === 'NO_COMMENT' && /docs\/plan\.md may belong to this file/.test(error.message!))
    assert.equal(existsSync(recordOf(at('docs/plan.md'))), true)
  })

  it('refuses with the next step', async () => {
    const { base, at, write, add, addTool, change, session } = await prepared()
    addTool('note_comment')
    const id = await add('docs/plan.md', 'closed')
    await change('docs/plan.md', { kind: 'resolve', id, resolved: true })
    await write('.dsh/notes/idea.md', 'Idea\n')
    await write('text.txt', 'Text\n')
    await writeFile(join(base, 'outside.md'), 'Outside\n')
    await write('docs/.other.md.comments', '{"form":2,"threads":[{"id":"a1","messages":[{"by":"user","at":1,"text":"later"}]}]}')
    const { list, reply } = session('s1')
    const refused = async (attempt: Promise<unknown>, expected: string, step: RegExp): Promise<void> => {
      await assert.rejects(attempt, (error: { code?: string; message?: string }) => {
        assert.equal(error.code, expected)
        assert.match(error.message!, step)
        return true
      })
    }
    for (const attempt of [list, (path: string) => reply(path, 'a1')]) {
      await refused(attempt('.dsh/notes/idea.md'), 'A_NOTE', /with note_comment/)
      await refused(attempt(join(base, 'outside.md')), 'OUTSIDE', /Only files in the workspace/)
      await refused(attempt('text.txt'), 'NOT_MARKDOWN', /Only Markdown/)
      await refused(attempt('docs/gone.md'), 'FS_NOT_FOUND', /the path it has now/)
    }
    await refused(reply('docs/plan.md', 'nope'), 'NO_COMMENT', /md_comment list returns/)
    await refused(reply('docs/plan.md', id), 'RESOLVED', /Nothing is left to do/)
    await refused(reply('docs/other.md', 'a1'), 'NEWER_FORM', /tell the user in the conversation/)
    assert.equal((await list('docs/other.md')).left, 1)
    assert.equal(existsSync(at('.dsh/notes/.idea.md.comments')), false)
  })

  it('does not send an agent to a tool that is not there', async () => {
    const { write, session } = await prepared()
    await write('.dsh/notes/idea.md', 'Idea\n')
    await assert.rejects(session('s1').list('.dsh/notes/idea.md'), ({ code, message }: { code?: string; message?: string }) => code === 'A_NOTE' && !message!.includes('note_comment'))
  })

  it('takes what an action needs, and nothing else', async () => {
    const { session, tool } = await prepared()
    const { call } = session('s1')
    for (const args of [
      { action: 'list', path: 'docs/plan.md', id: 'a1' }, { action: 'reply', path: 'docs/plan.md', id: 'a1', text: 'x' }, { action: 'reply', path: 'docs/plan.md', outcome: 'changed', text: 'x' }, { action: 'list', path: ' ' },
    ]) await assert.rejects(call(args), code('INVALID_ARGS'), JSON.stringify(args))
    await assert.rejects(tool().execute({ action: 'list', path: 'docs/plan.md' }, { signal: new AbortController().signal }), code('INVALID_ARGS'))
  })

  it('lets a Session that may write nothing read, but not answer', async () => {
    const { at, add, policy, session, read } = await prepared()
    const id = await add('docs/plan.md', 'one')
    policy.mode = 'read-only'
    const { list, reply } = session('s1')
    const before = await readFile(recordOf(at('docs/plan.md')), 'utf8')
    assert.equal((await list('docs/plan.md')).left, 1)
    await assert.rejects(reply('docs/plan.md', id), code('FS_SANDBOX_DENIED'))
    assert.equal(await readFile(recordOf(at('docs/plan.md')), 'utf8'), before)
    assert.equal((await read('docs/plan.md')).threads[0]!.messages.length, 1)
  })
})

describe('dsh\'s own file tools', () => {
  const [refused, allowed] = ['FS_PERMISSION_DENIED', 'allowed'].map(answer => ({ 'fs/write-intent': answer, 'fs/edit-intent': answer, 'fs/delete-intent': answer }))

  it('cannot change a record, there or not, nor through a link', async () => {
    const { at, add, session } = await prepared()
    await add('docs/plan.md', 'one')
    await symlink(at('docs/.plan.md.comments'), at('innocent.txt'))
    await symlink(at('docs/other.md'), at('docs/.linked.md.comments'))
    const { intents, builtIn } = session('s1')
    for (const path of ['docs/.plan.md.comments', 'docs/.other.md.comments', 'docs/.new.markdown.comments', 'innocent.txt', 'docs/.linked.md.comments']) assert.deepEqual(await intents(path), refused, path)
    for (const path of ['docs/plan.md', 'docs/plan.md.comments', 'docs/.env', 'docs/.plan.md.json']) assert.deepEqual(await intents(path), allowed, path)
    assert.deepEqual(await intents('docs/.plan.md.comments', { host: {} }), allowed, 'on another machine')
    await assert.rejects(builtIn('docs/.plan.md.comments', '{}'), (error: Error) => /Read and answer them with md_comment/.test(error.message))
  })

  it('may read one', async () => {
    const { at, add, session, ctx, target } = await prepared()
    await add('docs/plan.md', 'one')
    await session('s1').read('docs/.plan.md.comments')
    assert.equal(new TextDecoder().decode(await ctx.fs.readBytes(await target(at('docs/.plan.md.comments')), undefined, 10_000)).includes('"one"'), true)
  })

  it('do not part a file from its comments by saving it after it was renamed', async () => {
    const { at, add, session, read } = await prepared()
    await add('docs/plan.md', 'on the plan', QUOTE)
    await rename(at('docs/plan.md'), at('docs/release.md'))
    await session('s1').builtIn('docs/release.md', { oldString: 'quarter', newString: 'year' })
    assert.deepEqual(texts(await read('docs/release.md')), ['on the plan'])
    // Nor by saving it before it is renamed.
    await session('s1').builtIn('docs/release.md', '# All new\n')
    await read('docs/other.md')
    await rename(at('docs/release.md'), at('docs/final.md'))
    const { threads, stray } = await read('docs/final.md')
    assert.deepEqual([texts({ threads }), stray, existsSync(recordOf(at('docs/plan.md')))], [['on the plan'], undefined, false])
  })

  it('have the comments come along as soon as a renamed file is read', async () => {
    const { at, add, session, read } = await prepared()
    await add('docs/plan.md', 'on the plan', QUOTE)
    await rename(at('docs/plan.md'), at('docs/release.md'))
    await session('s1').read('docs/release.md')
    // Whatever the page asks for comes after what the tool has set off.
    await read('docs/other.md')
    assert.deepEqual([existsSync(recordOf(at('docs/release.md'))), existsSync(recordOf(at('docs/plan.md')))], [true, false])
  })

  it('take the comments along when a patch gives a file a new name', async () => {
    const { at, add, session, read } = await prepared()
    await add('docs/plan.md', 'on the plan')
    await session('s1').patch([{ path: 'docs/plan.md', to: 'archive/release.md' }])
    const { threads, stray } = await read('archive/release.md')
    assert.deepEqual([texts({ threads }), stray, existsSync(recordOf(at('docs/plan.md')))], [['on the plan'], undefined, false])
    // It is known by the number it has there.
    await rename(at('archive/release.md'), at('final.md'))
    assert.deepEqual(texts(await read('final.md')), ['on the plan'])
  })

  it('take them along also when the file was renamed right before that', async () => {
    const { at, add, session, read } = await prepared()
    await add('docs/plan.md', 'on the plan')
    await rename(at('docs/plan.md'), at('docs/draft.md'))
    await session('s1').patch([{ path: 'docs/draft.md', to: 'docs/release.md' }])
    assert.deepEqual(texts(await read('docs/release.md')), ['on the plan'])
    for (const path of ['docs/plan.md', 'docs/draft.md']) assert.equal(existsSync(recordOf(at(path))), false, path)
  })

  it('take each file\'s own comments along in a patch of many', async () => {
    const { at, write, add, session, read } = await prepared()
    await write('plan.md', 'Another plan\n')
    await write('gone.md', 'Gone\n')
    await write('both.md', 'Both\n')
    for (const path of ['docs/plan.md', 'docs/other.md', 'plan.md', 'gone.md', 'both.md']) await add(path, `on ${path}`)
    await session('s1').patch([
      { path: 'both.md', text: 'New\n' }, { path: 'docs/other.md', text: 'New\n' }, { path: 'both.md' }, { path: 'docs/plan.md', to: 'docs/release.md' }, { path: 'gone.md' }, { path: 'plan.md', to: 'plan.txt' },
    ])
    assert.deepEqual(texts(await read('docs/release.md')), ['on docs/plan.md'])
    assert.deepEqual(texts(await read('docs/other.md')), ['on docs/other.md'])
    // What was deleted, or is no Markdown any more, has its comments where they were.
    for (const path of ['plan.md', 'gone.md', 'both.md']) assert.equal(existsSync(recordOf(at(path))), true, path)
  })

  it('take each file\'s own along when names go from one to the next in a patch', async () => {
    const { add, session, read } = await prepared()
    await add('docs/plan.md', 'on the plan')
    await add('docs/other.md', 'on the rota')
    const { patch } = session('s1')
    await patch([{ path: 'docs/plan.md', to: 'x.md' }, { path: 'docs/other.md', to: 'docs/plan.md' }, { path: 'x.md', to: 'docs/other.md' }])
    assert.deepEqual([texts(await read('docs/plan.md')), texts(await read('docs/other.md'))], [['on the rota'], ['on the plan']])
    await patch([{ path: 'docs/plan.md', to: 'docs/rota.md' }, { path: 'docs/plan.md', text: 'New\n' }])
    const [rota, plan] = [await read('docs/rota.md'), await read('docs/plan.md')]
    assert.deepEqual([texts(rota), rota.stray, texts(plan), plan.stray], [['on the rota'], undefined, [], undefined])
  })

  it('add them to those that are there when a patch puts a file over another', async () => {
    const { add, session, read } = await prepared()
    await add('docs/plan.md', 'on the plan')
    await add('docs/other.md', 'on the rota')
    await session('s1').patch([{ path: 'docs/plan.md', to: 'docs/other.md' }])
    assert.deepEqual(texts(await read('docs/other.md')), ['on the rota', 'on the plan'])
  })

  it('leave comments alone on another machine, in notes and outside the workspace', async () => {
    const { base, at, add, session, read, write } = await prepared()
    await write('.dsh/notes/idea.md', 'Idea\n')
    await add('docs/plan.md', 'on the plan')
    const record = recordOf(at('docs/plan.md'))
    const { patch, builtIn } = session('s1')
    await patch([{ path: 'docs/plan.md', to: 'docs/release.md' }], { host: {} })
    await read('docs/other.md')
    assert.equal(existsSync(record), true)
    await patch([{ path: 'docs/release.md', to: 'docs/plan.md' }], { host: {} })
    await patch([{ path: 'docs/plan.md', to: '.dsh/notes/plan.md' }])
    await read('docs/other.md')
    assert.deepEqual([existsSync(record), existsSync(at('.dsh/notes/.plan.md.comments'))], [true, false])
    await rename(at('.dsh/notes/plan.md'), join(base, 'plan.md'))
    await builtIn(join(base, 'plan.md'), 'Outside\n')
    await read('docs/other.md')
    assert.deepEqual([existsSync(record), existsSync(join(base, '.plan.md.comments'))], [true, false])
  })

  it('neither wait for comments nor fail with them', async () => {
    const { at, add, session, read } = await prepared()
    await add('docs/plan.md', 'on the plan', QUOTE)
    await rename(at('docs/plan.md'), at('docs/release.md'))
    // Something is in the place of the record that can be neither read nor replaced.
    await mkdir(recordOf(at('docs/release.md')))
    await session('s1').builtIn('docs/release.md', { oldString: 'quarter', newString: 'year' })
    await session('unknown').builtIn('docs/release.md', { oldString: 'year', newString: 'month' })
    assert.equal(await readFile(at('docs/release.md'), 'utf8'), PLAN.replace('quarter', 'month'))
    await rm(recordOf(at('docs/release.md')), { recursive: true })
    assert.equal((await read('docs/release.md')).stray?.name, 'docs/plan.md')
  })
})
