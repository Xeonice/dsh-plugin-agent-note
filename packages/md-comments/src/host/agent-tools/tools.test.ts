/** The tool agents have for comments. */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { prepared } from '../../../test-setup/host.ts'
import { PLAN, QUOTE, code } from '../../../test-setup/world.ts'
import { NO_IDS } from '../../shared-with-plugins/both/tool.ts'
import { recordOf } from '../disk/record.ts'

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
    assert.equal(shown({ action: 'reply' }, first), `Replied. 1 comment is waiting for your reply. ${NO_IDS}`)
    assert.equal(shown({ action: 'reply' }, await reply('docs/plan.md', two)), `Replied. No comment is waiting for your reply. ${NO_IDS}`)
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
