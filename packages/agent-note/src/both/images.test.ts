/** What becomes of the pictures in a text whose note is moved. */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { JPEG, PNG, startPictures } from '../../test-setup/pictures.ts'
import { broughtAlong } from './images.ts'

test('what is typed into a note while it is moved shows the pictures where the note is now', async () => {
  const { library, add, put, change } = await startPictures()
  await change({ kind: 'createFolder', name: 'Work' })
  const path = join(library, 'a.md')
  const [one, two] = [await add(path, PNG), await add(path, JPEG)]
  const before = `# A\n\n![one](${one})\n\n![two](${two} "Two")\n\n\`![one](${one})\`\n`
  await put(path, before)
  const now = await readFile((await change({ kind: 'move', path, folder: 'Work' })).path!, 'utf8')
  assert.notEqual(now, before)
  assert.equal(broughtAlong(`${before}\nMore: ![one](${one})\n`, before, now), `${now}\nMore: ![one](../${one})\n`)
  // Taking one out is typing as well.
  assert.equal(broughtAlong(`![two](${two})`, before, now), `![two](../${two})`)
  assert.equal(broughtAlong(before, before, `${now}and more`), undefined)
  assert.equal(broughtAlong(before, before, now.replace(`![one](../${one})`, 'one')), undefined)
})
