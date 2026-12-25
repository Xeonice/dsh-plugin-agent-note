/** What is remembered of files with comments, to find them again. */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chmod, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { QUOTE, isRoot, texts, world } from '../../../test-setup/world.ts'
import { recordOf } from './record.ts'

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
