/** dsh's own file tools on files with comments, and on the comments themselves. */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, rm, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { prepared } from '../../../test-setup/host.ts'
import { PLAN, QUOTE, texts } from '../../../test-setup/world.ts'
import { recordOf } from '../disk/record.ts'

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
