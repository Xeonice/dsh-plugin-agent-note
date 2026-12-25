/** Which files can have comments, and what the page hears of the others. */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { prepared } from '../../test-setup/host.ts'
import { texts } from '../../test-setup/world.ts'

describe('the page', () => {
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
})
