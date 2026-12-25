/** Comments of several people at once: in one dsh, and in two that run beside each other. */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { promisify } from 'node:util'
import { texts, world } from './world.ts'

const run = promisify(execFile)
const said = (name: string, count: number): string[] => Array.from({ length: count }, (_, index) => `${name} ${index}`)

describe('many comments at once', () => {
  it('are all kept in one process', async () => {
    const { add, read } = await world()
    await Promise.all(said('one', 20).map(text => add('docs/plan.md', text)))
    assert.deepEqual(texts(await read('docs/plan.md')), said('one', 20))
  })

  it('are all kept in two, on one file and on different ones', async () => {
    const { root, at, memory, read, add } = await world()
    await add('docs/plan.md', 'first')
    const seen = new Set<string>()
    let isDone = false
    const watching = (async () => { while (!isDone) for (const name of await readdir(at('docs'))) seen.add(name) })()
    const other = (path: string, name: string) => run(process.execPath, [join(import.meta.dirname, 'writer.ts'), memory, root, at(path), name, '40'])
    await Promise.all([other('docs/plan.md', 'a'), other('docs/plan.md', 'b'), other('docs/other.md', 'c')])
    isDone = true
    await watching
    assert.deepEqual(texts(await read('docs/plan.md')).toSorted(), ['first', ...said('a', 40), ...said('b', 40)].toSorted())
    assert.deepEqual(texts(await read('docs/other.md')), said('c', 40))
    assert.deepEqual([...seen].filter(name => name.includes('.lock')), [], 'no lock is put into the folders of the user')
    assert.deepEqual(Object.keys(JSON.parse(await readFile(memory, 'utf8')).files).toSorted(), [at('docs/other.md'), at('docs/plan.md')])
  })

  it('go with the file when another dsh has found it under its new name meanwhile', async () => {
    const { sh, start, add, read } = await world()
    const other = start()
    await add('docs/plan.md', 'old', 'Risks')
    await sh('mv docs/plan.md docs/release.md')
    await Promise.all([read('docs/release.md', other), add('docs/release.md', 'new'), read('docs/release.md')])
    assert.deepEqual(texts(await read('docs/release.md')), ['old', 'new'])
  })
})
