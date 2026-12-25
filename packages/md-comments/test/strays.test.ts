/** What becomes of comments when more than one file, more than one look or more than one answer is in play. */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chmod, mkdir, readFile, readdir, stat, symlink, utimes, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { recordOf } from '../src/record.ts'
import { OTHER, PLAN, QUOTE, code, texts, world } from './world.ts'

/** Nobody can be kept from writing as root. */
const isRoot = process.getuid?.() === 0

describe('another file at the old path', () => {
  const rotated = async () => {
    const project = await world()
    await project.add('docs/plan.md', 'on the first plan', 'Risks')
    await project.sh('mv docs/plan.md docs/plan-w51.md; printf "# Next plan\\n\\n## Risks\\n\\nNothing yet.\\n" > docs/plan.md')
    return project
  }

  it('leaves the comments where they are, whatever it says, and asks about the file that was renamed', async () => {
    const { at, read } = await rotated()
    assert.deepEqual([texts(await read('docs/plan.md')), (await read('docs/plan.md')).stray], [['on the first plan'], undefined])
    assert.deepEqual((await read('docs/plan-w51.md')).stray, { from: at('docs/plan.md'), name: 'docs/plan.md', count: 1, isGone: false })
  })

  it('keeps the comments that were made on it since', async () => {
    const { at, read, add, change } = await rotated()
    await add('docs/plan.md', 'on the next plan', 'Nothing yet.')
    await add('docs/plan.md', 'on all of the next plan')
    assert.equal((await read('docs/plan-w51.md')).stray?.count, 1)
    const { threads, stray } = await change('docs/plan-w51.md', { kind: 'attach', from: at('docs/plan.md') })
    assert.deepEqual([texts({ threads }), stray], [['on the first plan'], undefined])
    const left = await read('docs/plan.md')
    assert.deepEqual([texts(left), left.stray], [['on the next plan', 'on all of the next plan'], undefined])
  })

  it('has none left when all of them were about the other file', async () => {
    const { at, read, change, hasRecord } = await rotated()
    await change('docs/plan-w51.md', { kind: 'attach', from: at('docs/plan.md') })
    assert.deepEqual([await read('docs/plan.md'), hasRecord('docs/plan.md')], [{ threads: [], record: recordOf(at('docs/plan.md')) }, false])
  })

  it('is asked about once the first file has comments of its own too', async () => {
    const { at, read, add, change } = await rotated()
    await add('docs/plan-w51.md', 'made before answering')
    assert.equal((await read('docs/plan-w51.md')).stray?.from, at('docs/plan.md'))
    assert.deepEqual(texts(await change('docs/plan-w51.md', { kind: 'attach', from: at('docs/plan.md') })), ['made before answering', 'on the first plan'])
  })

  for (const order of [['docs/backup.md', 'docs/plan.md'], ['docs/plan.md', 'docs/backup.md']]) {
    it(`does not take the comments from the file somebody works on when ${order[0]} is opened first`, async () => {
      const { sh, add, read } = await world()
      await add('docs/plan.md', 'work goes on', QUOTE)
      await sh('mv docs/plan.md docs/backup.md; cp docs/backup.md docs/plan.md')
      for (const path of order) await read(path)
      assert.deepEqual([texts(await read('docs/plan.md')), texts(await read('docs/backup.md'))], [['work goes on'], []])
    })
  }

  it('does not mix the comments of a folder that was put aside with those from git', async () => {
    const { sh, add, read } = await world()
    await sh('git init -q -b main')
    await add('docs/plan.md', 'committed', QUOTE)
    await sh('git add -A; git commit -qm x')
    await add('docs/plan.md', 'only here', 'Risks')
    await sh('mv docs docs-mine; git checkout -q -- docs')
    const [mine, restored] = [await read('docs-mine/plan.md'), await read('docs/plan.md')]
    assert.deepEqual([texts(mine), mine.stray], [['committed', 'only here'], undefined])
    assert.deepEqual([texts(restored), restored.stray], [['committed'], undefined])
  })

  it('has comments of its own that are not about the file that was renamed, whoever took the old ones away', async () => {
    const { sh, add, read } = await world()
    await add('docs/plan.md', 'on the first plan', QUOTE)
    await sh('rm docs/.plan.md.comments; mv docs/plan.md docs/old.md; echo "All new" > docs/plan.md')
    await add('docs/plan.md', 'on the next plan', 'All new')
    assert.equal((await read('docs/old.md')).stray, undefined)
  })

  it('is told from the first one after a save of the second name', async () => {
    const { at, sh, add, read } = await world()
    await sh('ln docs/plan.md docs/second.md')
    await add('docs/plan.md', 'on the plan', QUOTE)
    await sh('replace s/quarter/year/ docs/plan.md')
    await read('docs/plan.md')
    await add('docs/plan.md', 'on the saved plan')
    assert.deepEqual((await read('docs/second.md')).stray, { from: at('docs/plan.md'), name: 'docs/plan.md', count: 1, isGone: false })
  })
})

describe('two files with comments', () => {
  for (const order of [['docs/plan.md', 'docs/other.md'], ['docs/other.md', 'docs/plan.md']]) {
    it(`trade them with their names, ${order[0]} opened first`, async () => {
      const { sh, add, read, warnings } = await world()
      await add('docs/plan.md', 'on the plan', QUOTE)
      await add('docs/other.md', 'on the rota', 'Anna covers')
      await sh('mv docs/plan.md x; mv docs/other.md docs/plan.md; mv x docs/other.md')
      for (const path of [...order, ...order]) {
        const { threads, stray } = await read(path)
        assert.deepEqual([texts({ threads }), stray], [[path === 'docs/plan.md' ? 'on the rota' : 'on the plan'], undefined])
      }
      assert.deepEqual(warnings, [])
    })
  }

  it('have them already when their folders have changed places', async () => {
    const { sh, add, read } = await world({ 'a/plan.md': PLAN, 'b/plan.md': OTHER })
    await add('a/plan.md', 'on the plan', QUOTE)
    await add('b/plan.md', 'on the rota', 'Anna covers')
    await sh('mv a x; mv b a; mv x b')
    for (const [path, said] of [['a/plan.md', 'on the rota'], ['b/plan.md', 'on the plan'], ['a/plan.md', 'on the rota']] as const) {
      const { threads, stray } = await read(path)
      assert.deepEqual([texts({ threads }), stray], [[said], undefined], path)
    }
  })

  for (const order of [['docs/plan.md', 'old/plan.md'], ['old/plan.md', 'docs/plan.md']]) {
    it(`have them already when one folder takes the place of the other, ${order[0]} opened first`, async () => {
      const { sh, add, read } = await world({ 'docs/plan.md': PLAN, 'new/plan.md': OTHER })
      await add('docs/plan.md', 'on the plan', QUOTE)
      await add('new/plan.md', 'on the rota', 'Anna covers')
      await sh('mv docs old; mv new docs')
      for (const path of order) {
        const { threads, stray } = await read(path)
        assert.deepEqual([texts({ threads }), stray], [[path === 'docs/plan.md' ? 'on the rota' : 'on the plan'], undefined], path)
      }
    })
  }

  it('are not traded back by a dsh with another home, which knows them from before', async () => {
    const { base, sh, add, read, start } = await world()
    await add('docs/plan.md', 'on the plan', QUOTE)
    await add('docs/other.md', 'on the rota', 'Anna covers')
    const second = start(join(base, 'another home', 'index.json'))
    for (const path of ['docs/plan.md', 'docs/other.md']) await read(path, second)
    await sh('mv docs/plan.md x; mv docs/other.md docs/plan.md; mv x docs/other.md')
    await read('docs/plan.md')
    for (const by of [second, undefined]) assert.deepEqual([texts(await read('docs/plan.md', by)), texts(await read('docs/other.md', by))], [['on the rota'], ['on the plan']])
  })

  it('leave it to the user when they are back at their places, and one has got comments at the other', async () => {
    const { at, sh, add, read } = await world()
    const trade = 'mv docs/plan.md x; mv docs/other.md docs/plan.md; mv x docs/other.md'
    await add('docs/plan.md', 'on the plan', QUOTE)
    await sh(trade)
    assert.equal((await read('docs/other.md')).stray?.name, 'docs/plan.md')
    await read('docs/plan.md')
    await add('docs/other.md', 'also on the plan', 'Risks')
    await sh(trade)
    const { threads, stray } = await read('docs/plan.md')
    assert.deepEqual([texts({ threads }), stray], [['on the plan'], { from: at('docs/other.md'), name: 'docs/other.md', count: 1, isGone: false }])
  })

  for (const [when, interrupted] of [['before the first one had its own', 'b/.plan.md.comments'], ['after that', 'a/.plan.md.comments']] as const) {
    it(`have their own in the end when a trade was interrupted ${when}`, async () => {
      const { at, sh, add, read, record } = await world({ 'a/plan.md': PLAN, 'b/plan.md': OTHER })
      await add('a/plan.md', 'on the plan', QUOTE)
      await add('b/plan.md', 'on the rota', 'Anna covers')
      const [plan, rota] = [JSON.parse(await record('a/plan.md')).threads[0], JSON.parse(await record('b/plan.md')).threads[0]]
      await sh('mv a/plan.md x; mv b/plan.md a/plan.md; mv x b/plan.md')
      await writeFile(at('b/.plan.md.comments'), JSON.stringify({ form: 1, threads: [rota, plan] }))
      if (interrupted.startsWith('a')) await writeFile(at(interrupted), JSON.stringify({ form: 1, threads: [rota] }))
      const [a, b] = [await read('a/plan.md'), await read('b/plan.md')]
      assert.deepEqual([texts(a).includes('on the rota'), texts(b).includes('on the plan'), a.stray, b.stray], [true, true, undefined, undefined])
    })
  }

  it('are asked about when three have changed places', async () => {
    const { at, sh, add, read, change } = await world({ 'a.md': 'A\n', 'b.md': 'B\n', 'c.md': 'C\n' })
    for (const name of ['a', 'b', 'c']) await add(`${name}.md`, `on ${name}`, name.toUpperCase())
    await sh('mv a.md x; mv b.md a.md; mv c.md b.md; mv x c.md')
    for (const [path, from] of [['a.md', 'b.md'], ['b.md', 'c.md'], ['c.md', 'a.md']] as const) {
      const { stray } = await read(path)
      assert.equal(stray?.from, at(from))
      await change(path, { kind: 'attach', from: at(from) })
    }
    for (const [path, said] of [['a.md', 'on b'], ['b.md', 'on c'], ['c.md', 'on a']] as const) {
      const { threads, stray } = await read(path)
      assert.deepEqual([texts({ threads }), stray], [[said], undefined])
    }
  })

  it('stay apart when one takes the place of the other, which was put aside', async () => {
    const { at, sh, add, read, change } = await world()
    await add('docs/plan.md', 'on the plan', QUOTE)
    await add('docs/other.md', 'on the rota', 'Anna covers')
    await sh('mv docs/plan.md docs/old.md; mv docs/other.md docs/plan.md')
    assert.equal((await read('docs/plan.md')).stray?.from, at('docs/other.md'))
    await change('docs/plan.md', { kind: 'attach', from: at('docs/other.md') })
    assert.deepEqual((await read('docs/old.md')).stray, { from: at('docs/plan.md'), name: 'docs/plan.md', count: 1, isGone: false })
    await change('docs/old.md', { kind: 'attach', from: at('docs/plan.md') })
    assert.deepEqual([texts(await read('docs/old.md')), texts(await read('docs/plan.md'))], [['on the plan'], ['on the rota']])
  })

  it('leave it to the user when one was moved over the other', async () => {
    const { at, sh, add, read } = await world()
    await add('docs/plan.md', 'on the plan', QUOTE)
    await add('docs/other.md', 'on the rota', 'Anna covers')
    await sh('mv docs/plan.md docs/other.md')
    const { threads, stray } = await read('docs/other.md')
    assert.deepEqual([texts({ threads }), stray], [['on the rota'], { from: at('docs/plan.md'), name: 'docs/plan.md', count: 1, isGone: true }])
  })

  it('are one after a merge, when the file was renamed on one side only', async () => {
    const { at, sh, add, read, change, start, base } = await world()
    await sh('git init -q -b main')
    await add('docs/plan.md', 'of both', QUOTE)
    await sh('git add -A; git commit -qm x; git checkout -qb b; git mv docs/plan.md docs/release.md')
    const theirs = start(join(base, 'home', 'theirs.json'))
    await change('docs/release.md', { kind: 'attach', from: at('docs/plan.md') }, theirs)
    await add('docs/release.md', 'theirs', 'Risks', theirs)
    await sh('git add -A; git commit -qm mv; git checkout -q main')
    await add('docs/plan.md', 'mine', 'Steps')
    await sh('git add -A; git commit -qm mine; git merge -q --no-edit b || true')
    const { threads, stray } = await read('docs/release.md')
    // Git may have put mine into the renamed record or left them at the old path.
    if (stray !== undefined) assert.equal(stray.count, 1)
    const all = stray === undefined ? { threads } : await change('docs/release.md', { kind: 'attach', from: stray.from })
    assert.deepEqual(texts(all).toSorted(), ['mine', 'of both', 'theirs'])
  })
})

describe('the question', () => {
  it('stays until it is answered, also when the file gets other comments', async () => {
    const { at, sh, add, read, change } = await world()
    await add('docs/plan.md', 'old', QUOTE)
    await sh('mv docs/plan.md docs/release.md; replace s/quarter/year/ docs/release.md')
    await add('docs/release.md', 'new', 'Risks')
    assert.deepEqual((await read('docs/release.md')).stray, { from: at('docs/plan.md'), name: 'docs/plan.md', count: 1, isGone: true })
    assert.deepEqual(texts(await change('docs/release.md', { kind: 'attach', from: at('docs/plan.md') })), ['new', 'old'])
  })

  for (const isSeen of [true, false]) {
    it(`stays when the file is saved before it is answered, the new one at the old path ${isSeen ? '' : 'not '}opened yet`, async () => {
      const { at, sh, add, read, change } = await world()
      await add('docs/plan.md', 'on the first plan', QUOTE)
      await sh('mv docs/plan.md docs/old.md; echo "Next plan" > docs/plan.md')
      if (isSeen) await add('docs/plan.md', 'on the next plan', 'Next plan')
      const { stray } = await read('docs/old.md')
      assert.deepEqual(stray, { from: at('docs/plan.md'), name: 'docs/plan.md', count: 1, isGone: false })
      for (let save = 0; save < 2; save += 1) {
        await sh(`replace s/plan/PLAN$RANDOM/ docs/old.md; replace s/plan/PLAN$RANDOM/ docs/plan.md`)
        await read('docs/plan.md')
        assert.deepEqual((await read('docs/old.md')).stray, stray)
      }
      assert.deepEqual(texts(await change('docs/old.md', { kind: 'attach', from: at('docs/plan.md') })), ['on the first plan'])
      assert.deepEqual(texts(await read('docs/plan.md')), isSeen ? ['on the next plan'] : [])
    })
  }

  it('is not asked about a file that is back at its path', async () => {
    const { sh, add, read } = await world()
    await add('docs/plan.md', 'on the plan', QUOTE)
    await sh('mv docs/plan.md docs/old.md; echo "Next plan" > docs/plan.md')
    assert.equal((await read('docs/old.md')).stray?.name, 'docs/plan.md')
    await sh('mv docs/old.md x; mv docs/plan.md docs/old.md; mv x docs/plan.md')
    assert.equal((await read('docs/old.md')).stray, undefined)
    const { threads, stray } = await read('docs/plan.md')
    assert.deepEqual([texts({ threads }), stray], [['on the plan'], undefined])
  })

  it('is about the best fit first, and then about the next one', async () => {
    const { at, sh, add, read, change } = await world({ 'a.md': PLAN, 'b.md': PLAN })
    await add('a.md', 'found')
    await add('a.md', 'found', QUOTE)
    await add('a.md', 'not found', 'Customers noticed it twice in September')
    await add('b.md', 'better', QUOTE)
    await sh('grep -v Customers a.md > c.md; rm a.md b.md')
    assert.equal((await read('c.md')).stray?.name, 'b.md')
    assert.equal((await change('c.md', { kind: 'refuse', from: at('b.md') })).stray?.name, 'a.md')
    assert.equal((await change('c.md', { kind: 'refuse', from: at('a.md') })).stray, undefined)
  })

  it('is asked when half of what the comments are about is there, and not for less', async () => {
    const { sh, add, read } = await world({ 'a.md': PLAN })
    await add('a.md', 'found', QUOTE)
    await add('a.md', 'not found', 'Customers noticed it twice in September')
    await sh('grep -v Customers a.md > b.md; rm a.md')
    assert.equal((await read('b.md')).stray?.count, 2)
    await sh('grep -v Customers b.md > a.md')
    await add('a.md', 'found', 'Remove the old queue and its dashboards')
    await sh('grep -v dashboards b.md > c.md; rm a.md b.md')
    assert.equal((await read('c.md')).stray, undefined)
  })

  it('is asked for other files after it was refused for one', async () => {
    const { at, sh, add, read, change } = await world()
    await add('docs/plan.md', 'on the plan', QUOTE)
    await sh('cp docs/plan.md docs/a.md; cp docs/plan.md docs/b.md; rm docs/plan.md')
    assert.equal((await change('docs/a.md', { kind: 'refuse', from: at('docs/plan.md') })).stray, undefined)
    assert.equal((await read('docs/b.md')).stray?.name, 'docs/plan.md')
    await sh('mv docs/a.md docs/c.md; echo changed >> docs/c.md')
    assert.equal((await read('docs/c.md')).stray?.name, 'docs/plan.md', 'without comments nobody knows what this was before')
  })

  it('is not asked again when a file with comments was renamed since', async () => {
    const { at, sh, add, read, change } = await world()
    await add('docs/plan.md', 'on the plan', QUOTE)
    await sh('cp docs/plan.md docs/a.md; rm docs/plan.md')
    await change('docs/a.md', { kind: 'refuse', from: at('docs/plan.md') })
    await add('docs/a.md', 'its own')
    await sh('mv docs/a.md docs/c.md')
    const { threads, stray } = await read('docs/c.md')
    assert.deepEqual([texts({ threads }), stray], [['its own'], undefined])
  })

  it('was about a file that only says the same, so the comments follow when their own file gets that name', async () => {
    const { at, sh, add, read, change } = await world()
    await sh('cp docs/plan.md docs/release.md')
    await add('docs/plan.md', 'on the plan', QUOTE)
    await sh('mv docs/plan.md "$B/away.md"')
    await change('docs/release.md', { kind: 'refuse', from: at('docs/plan.md') })
    await sh('mv "$B/away.md" docs/plan.md; mv docs/plan.md docs/release.md')
    assert.deepEqual(texts(await read('docs/release.md')), ['on the plan'])
  })

  it('counts for the very same file also when the other one goes', async () => {
    const { at, sh, add, read, change, hasRecord } = await world()
    await add('docs/plan.md', 'on the plan', QUOTE)
    await sh('mv docs/plan.md docs/old.md; echo "Next plan" > docs/plan.md')
    await change('docs/old.md', { kind: 'refuse', from: at('docs/plan.md') })
    await sh('rm docs/plan.md')
    const { threads, stray } = await read('docs/old.md')
    assert.deepEqual([threads, stray, hasRecord('docs/plan.md')], [[], undefined, true])
  })

  it('does not count as answered any more once the file is back and has got more comments', async () => {
    const { at, sh, add, read, change } = await world()
    const away = 'mv docs/plan.md docs/old.md; echo "Next plan" > docs/plan.md'
    const back = 'mv docs/old.md docs/plan.md'
    await add('docs/plan.md', 'on the plan', QUOTE)
    for (const [round, texted] of [['one', ['on the plan', 'one']], ['two', ['on the plan', 'one', 'two']]] as const) {
      await sh(away)
      const { stray } = await read('docs/old.md')
      assert.equal(stray?.from, at('docs/plan.md'))
      assert.equal((await change('docs/old.md', { kind: 'refuse', from: stray!.from })).stray, undefined)
      await sh(back)
      await add('docs/plan.md', round)
      assert.deepEqual(texts(await read('docs/plan.md')), texted)
    }
    await sh('mv docs/plan.md docs/old.md')
    assert.deepEqual(texts(await read('docs/old.md')), ['on the plan', 'one', 'two'])
  })

  for (const kind of ['attach', 'refuse'] as const) {
    it(`can be answered with ${kind} when the folder is a link by now`, async () => {
      const { at, sh, add, read, change } = await world()
      await add('docs/plan.md', 'on the plan', QUOTE)
      await sh('mv docs guides; ln -s guides docs; cp guides/plan.md guides/release.md; rm guides/plan.md')
      const { stray } = await read('guides/release.md')
      assert.deepEqual(stray, { from: at('guides/plan.md'), name: 'guides/plan.md', count: 1, isGone: true })
      const { threads, stray: next } = await change('guides/release.md', { kind, from: stray!.from })
      assert.deepEqual([texts({ threads }), next], [kind === 'attach' ? ['on the plan'] : [], undefined])
    })
  }

  it('lets everybody else have a turn while many comments are looked for', async () => {
    const { at, read, add, record } = await world()
    await add('docs/plan.md', 'x', QUOTE)
    const [thread] = JSON.parse(await record('docs/plan.md')).threads
    const threads = Array.from({ length: 400 }, (_, index) => ({ ...thread, id: `a${index}`, passage: { ...thread.passage, exact: `Nothing here says number ${index} of these.` } }))
    await writeFile(at('docs/.gone.md.comments'), JSON.stringify({ form: 1, threads }))
    let [turns, isDone] = [0, false]
    const next = (): void => { turns += 1; if (!isDone) setImmediate(next) }
    next()
    await read('docs/other.md')
    isDone = true
    assert.ok(turns > 200, `${turns} turns`)
  })

  it('is asked where the disk does not say when a file was made', async (test) => {
    const { at, sh, add, read } = await world()
    await utimes(at('docs/plan.md'), 0, 0)
    if ((await stat(at('docs/plan.md'), { bigint: true })).birthtimeNs !== 0n) return test.skip('this disk keeps it whatever happens')
    await add('docs/plan.md', 'on the plan', QUOTE)
    await sh('mv docs/plan.md docs/release.md')
    const { threads, stray } = await read('docs/release.md')
    assert.deepEqual([threads, stray?.name], [[], 'docs/plan.md'])
    assert.equal(existsSync(recordOf(at('docs/plan.md'))), true)
  })

  it('is asked about a file that was taken out of its folder after that got another name', async () => {
    const { at, sh, add, read, change } = await world({ 'docs/plan.md': PLAN, 'docs/other.md': OTHER, 'node_modules/x/readme.md': 'x' })
    await add('docs/plan.md', 'on the plan', QUOTE)
    await sh('mv docs papers; mkdir done; mv papers/plan.md done/release.md; mkdir node_modules/docs; cp papers/.plan.md.comments node_modules/docs')
    const from = at('papers/plan.md')
    assert.deepEqual((await read('done/release.md')).stray, { from, name: 'papers/plan.md', count: 1, isGone: true })
    const { threads, stray } = await change('done/release.md', { kind: 'attach', from })
    assert.deepEqual([texts({ threads }), stray], [['on the plan'], undefined])
    assert.equal(existsSync(recordOf(from)), false)
    assert.deepEqual((await read('done/release.md')).stray, undefined)
  })

  it('is not asked about the comments of a file that is still in such a folder', async () => {
    const { sh, add, read } = await world()
    await add('docs/plan.md', 'on the plan', QUOTE)
    // A copy has a number of its own, and the one that was moved is known by its own.
    await sh('mv docs papers; mkdir done; cp papers/plan.md x; mv papers/plan.md done/plan.md; mv x papers/plan.md')
    assert.equal((await read('done/plan.md')).stray, undefined)
    assert.deepEqual(texts(await read('papers/plan.md')), ['on the plan'])
  })

  it('is not about files of other workspaces, unless it is the very same file', async () => {
    const { base, comments, root, sh, add } = await world()
    await add('docs/plan.md', 'on the plan', QUOTE)
    const elsewhere = join(base, 'elsewhere')
    await sh('mkdir "$B/elsewhere"; cp docs/plan.md "$B/elsewhere/copy.md"; mv docs/plan.md "$B/elsewhere/plan.md"')
    assert.equal((await comments.read(join(elsewhere, 'copy.md'), elsewhere)).stray, undefined)
    assert.deepEqual(texts(await comments.read(join(elsewhere, 'plan.md'), elsewhere)), ['on the plan'])
    assert.equal(existsSync(recordOf(join(root, 'docs/plan.md'))), false)
  })

  it('is about Markdown under any of its endings, and what has another one keeps its comments', async () => {
    const { sh, add, read, hasRecord } = await world()
    await add('docs/plan.md', 'on the plan', QUOTE)
    await sh('mv docs/plan.md docs/plan.markdown')
    assert.deepEqual(texts(await read('docs/plan.markdown')), ['on the plan'])
    await sh('mv docs/plan.markdown docs/plan.mdx; mv docs/other.md docs/new.md')
    assert.deepEqual([(await read('docs/new.md')).stray, hasRecord('docs/plan.markdown')], [undefined, true])
    await sh('mv docs/plan.mdx docs/plan2.md')
    assert.deepEqual(texts(await read('docs/plan2.md')), ['on the plan'])
  })
})

describe('attach and refuse', () => {
  it('take only what the page can have been told', async () => {
    const { base, at, add, change, sh, write, hasRecord } = await world({ 'docs/plan.md': PLAN, 'docs/other.md': OTHER, '.dsh/notes/idea.md': 'Idea\n' })
    await add('docs/plan.md', 'on the plan', QUOTE)
    await mkdir(join(base, 'outside'))
    const record = await readFile(recordOf(at('docs/plan.md')), 'utf8')
    await writeFile(recordOf(join(base, 'outside/far.md')), record)
    await write('.dsh/notes/.gone.md.comments', record)
    await symlink(join(base, 'outside'), at('link'))
    for (const kind of ['attach', 'refuse'] as const) {
      const attempt = async (from: unknown): Promise<unknown> => change('docs/other.md', { kind, from } as never)
      for (const from of [join(base, 'outside/far.md'), at('link/far.md'), '/etc/x.md']) await assert.rejects(attempt(from), code('OUTSIDE'), from)
      for (const from of ['docs/plan.md', at('docs/../docs/plan.md').replace('/docs/plan.md', '/docs/../docs/plan.md'), at('docs/.plan.md.comments'), at('docs/plan.txt'), `${at('docs/plan.md')}/`, '', undefined, 1]) await assert.rejects(attempt(from), code('BAD_REQUEST'), String(from))
      await assert.rejects(attempt(at('.dsh/notes/gone.md')), code('A_NOTE'))
    }
    // The plan is there, and nobody has seen the other file in its place.
    await assert.rejects(change('docs/other.md', { kind: 'attach', from: at('docs/plan.md') }), code('NO_STRAY'))
    await assert.rejects(change('docs/other.md', { kind: 'attach', from: at('docs/nothing.md') }), code('NO_STRAY'))
    await assert.rejects(change('docs/plan.md', { kind: 'attach', from: at('docs/plan.md') }), code('NO_STRAY'))
    assert.deepEqual([hasRecord('docs/plan.md'), hasRecord('docs/other.md'), (await readdir(join(base, 'outside'))).length], [true, false, 1])
    await sh('test -L link')
  })

  it('give other ids to comments whose own are taken, and join those that are the same', async () => {
    const { at, sh, add, read, change, record } = await world({ 'a.md': PLAN, 'b.md': PLAN })
    const id = await add('a.md', 'of both', QUOTE)
    await sh('cp .a.md.comments .b.md.comments')
    await change('a.md', { kind: 'reply', id, text: 'only on a' })
    await add('a.md', 'of a', 'Risks')
    await add('b.md', 'of b', 'Steps')
    // The two new ones have the same id, as it is short.
    for (const [path, said] of [['.a.md.comments', 'of a'], ['.b.md.comments', 'of b']] as const) {
      const lines = (await readFile(at(path), 'utf8')).split('\n').map(line => line.includes(`"${said}"`) ? line.replace(/"id":"[^"]+"/, '"id":"same"') : line)
      await writeFile(at(path), lines.join('\n'))
    }
    await sh('rm a.md')
    assert.equal((await read('b.md')).stray?.count, 2)
    const { threads } = await change('b.md', { kind: 'attach', from: at('a.md') })
    assert.deepEqual(threads.map(thread => [thread.id, ...thread.messages.map(({ text }) => text)]), [[id, 'of both', 'only on a'], ['same', 'of b'], ['same2', 'of a']])
    assert.equal((await record('b.md')).split('\n').length, 6)
  })
})

describe('what is known of the files', () => {
  const known = async (path: string): Promise<{ form: number; files: Record<string, unknown>; refused: object }> => JSON.parse(await readFile(path, 'utf8'))

  it('has only files with comments, and loses those that are gone with theirs', async () => {
    const { at, memory, sh, add, read, change } = await world({ 'a.md': 'A\n', 'b.md': 'B\n', 'c.md': 'C\n' })
    await read('a.md')
    assert.equal(existsSync(memory), false)
    const id = await add('a.md', 'on a')
    await add('b.md', 'on b')
    assert.deepEqual(Object.keys((await known(memory)).files), [at('a.md'), at('b.md')])
    await change('a.md', { kind: 'delete', id })
    assert.deepEqual(Object.keys((await known(memory)).files), [at('b.md')])
    await sh('rm b.md .b.md.comments')
    await add('c.md', 'on c')
    assert.deepEqual(Object.keys((await known(memory)).files), [at('c.md')])
  })

  it('has files that may come back with their comments: from a branch, and on a disk that is away', async () => {
    const { base, at, start, sh, add, read } = await world()
    await sh('git init -q -b main; git add -A; git commit -qm start; mkdir "$B/disk"; cp docs/plan.md "$B/disk/plan.md"')
    const [disk, comments] = [join(base, 'disk'), start()]
    await comments.change(join(disk, 'plan.md'), disk, { kind: 'add', text: 'on the disk' })
    await sh('git checkout -qb work')
    await add('docs/plan.md', 'on the branch', QUOTE)
    await sh('git add -A; git commit -qm comments; git checkout -q main; mv "$B/disk" "$B/away"')
    await add('docs/other.md', 'meanwhile')
    await sh('rm docs/.other.md.comments; git checkout -q work; mv "$B/away" "$B/disk"; mkdir archive "$B/disk/archive"; replace s/quarter/year/ docs/plan.md; mv docs/plan.md archive/; mv "$B/disk/plan.md" "$B/disk/archive/"')
    assert.equal((await read('archive/plan.md')).stray?.from, at('docs/plan.md'))
    assert.deepEqual(texts(await comments.read(join(disk, 'archive/plan.md'), disk)), ['on the disk'])
  })

  it('goes with the files when their folder is renamed', async () => {
    const { memory, at, sh, add, read, change } = await world()
    await add('docs/plan.md', 'on the plan', QUOTE)
    await sh('mv docs/plan.md docs/old.md; echo "Next plan" > docs/plan.md')
    await add('docs/plan.md', 'on the next plan')
    await sh('mv docs guides')
    await read('guides/plan.md')
    assert.deepEqual(Object.keys((await known(memory)).files), [at('guides/plan.md')])
    assert.deepEqual((await read('guides/old.md')).stray, { from: at('guides/plan.md'), name: 'guides/plan.md', count: 1, isGone: false })
    await change('guides/old.md', { kind: 'refuse', from: at('guides/plan.md') })
    await sh('mv guides docs')
    await read('docs/plan.md')
    assert.equal((await read('docs/old.md')).stray, undefined)
  })

  it('is not written when nothing is new', async () => {
    const { memory, add, read } = await world()
    await add('docs/plan.md', 'on the plan')
    const { mtimeNs } = await stat(memory, { bigint: true })
    await read('docs/plan.md')
    await read('docs/other.md')
    assert.equal((await stat(memory, { bigint: true })).mtimeNs, mtimeNs)
  })

  it('can be damaged without harm to comments beside their file', async () => {
    const { memory, sh, add, read } = await world()
    await add('docs/plan.md', 'on the plan', QUOTE)
    for (const damaged of ['{"form":1,"fil', '[]', 'null', '{"files":{"/x.md":null,"/y.md":{"now":1,"was":[1,["a"],["a","b"]]}},"refused":{"/x.md":3,"/y.md":[1]}}']) {
      await writeFile(memory, damaged)
      assert.deepEqual(texts(await read('docs/plan.md')), ['on the plan'])
    }
    await writeFile(memory, '')
    await sh('mv docs/plan.md docs/release.md')
    assert.equal((await read('docs/release.md')).stray?.name, 'docs/plan.md', 'without it, there is no proof')
  })

  it('is not begun anew when it cannot be read for a while', { skip: isRoot }, async () => {
    const { memory, add } = await world()
    await add('docs/plan.md', 'on the plan')
    const before = await readFile(memory, 'utf8')
    await chmod(memory, 0)
    await add('docs/other.md', 'meanwhile')
    await chmod(memory, 0o600)
    assert.equal(await readFile(memory, 'utf8'), before)
  })

  it('is left as it is when a later version has written it', async () => {
    const { memory, add, read } = await world()
    const later = '{"form":2,"files":"in another way"}'
    await mkdir(dirname(memory))
    await writeFile(memory, later)
    await add('docs/plan.md', 'on the plan')
    assert.deepEqual([texts(await read('docs/plan.md')), await readFile(memory, 'utf8')], [['on the plan'], later])
  })

  it('may have no place at all', async () => {
    const { base, start, add, read, warnings } = await world()
    await writeFile(join(base, 'full'), '')
    const comments = start(join(base, 'full', 'index.json'))
    await add('docs/plan.md', 'one', QUOTE, comments)
    await add('docs/plan.md', 'two', undefined, comments)
    assert.deepEqual(texts(await read('docs/plan.md', comments)), ['one', 'two'])
    assert.notDeepEqual(warnings, [])
  })

  it('does not help another workspace with the same names', async () => {
    const [one, two] = [await world(), await world()]
    await one.add('docs/plan.md', 'on one', QUOTE)
    const comments = two.start(one.memory)
    assert.deepEqual(await comments.read(two.at('docs/plan.md'), two.root), { threads: [], record: recordOf(two.at('docs/plan.md')) })
  })
})

describe('folders that cannot be written', { skip: isRoot }, () => {
  it('leave the comments where they were until they can', async () => {
    const { at, sh, add, read, change, warnings, hasRecord } = await world()
    await add('docs/plan.md', 'on the plan', QUOTE)
    await sh('mkdir archive; mv docs/plan.md archive/plan.md; chmod 555 archive')
    try {
      assert.equal((await read('archive/plan.md')).stray?.name, 'docs/plan.md')
      assert.equal(warnings.length, 1)
      await assert.rejects(change('archive/plan.md', { kind: 'attach', from: at('docs/plan.md') }), code('FS_PERMISSION_DENIED'))
      assert.equal(hasRecord('docs/plan.md'), true)
    } finally {
      await chmod(at('archive'), 0o755)
    }
    const { threads, stray } = await read('archive/plan.md')
    assert.deepEqual([texts({ threads }), stray, hasRecord('docs/plan.md')], [['on the plan'], undefined, false])
  })

  it('do not keep comments from coming out of them, nor have them asked about twice', async () => {
    const { at, sh, add, read } = await world()
    await add('docs/plan.md', 'on the plan', QUOTE)
    await sh('mkdir archive; mv docs/plan.md archive/plan.md; chmod 555 docs')
    try {
      for (let look = 0; look < 2; look += 1) {
        const { threads, stray } = await read('archive/plan.md')
        assert.deepEqual([texts({ threads }), stray], [['on the plan'], undefined])
      }
    } finally {
      await chmod(at('docs'), 0o755)
    }
  })

  it('refuse a comment with a reason and nothing left behind', async () => {
    const { at, add } = await world()
    await chmod(at('docs'), 0o555)
    try {
      await assert.rejects(add('docs/plan.md', 'on the plan'), code('FS_PERMISSION_DENIED'))
      assert.deepEqual((await readdir(at('docs'))).toSorted(), ['other.md', 'plan.md'])
    } finally {
      await chmod(at('docs'), 0o755)
    }
  })
})
