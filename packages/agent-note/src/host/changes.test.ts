/** What an open page is told when notes change. */
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { startPage } from '../../test-setup/pages.ts'

test('a page hears about changes by the page API, by agents and by other programs', async () => {
  const { url, note, session, library, file } = await startPage()
  const gone = new AbortController()
  const response = await fetch(`${url}/changes`, { signal: gone.signal })
  let events = 0
  let pictures = 0
  const reading = (async () => {
    for await (const chunk of response.body!.pipeThrough(new TextDecoderStream())) {
      events += chunk.split('data:').length - 1
      pictures += chunk.split('data:pictures').length - 1
    }
  })().catch(() => {})
  /** Whether an action is announced; any number of events in a burst is fine. */
  const hears = async (what: string, act: () => Promise<unknown>): Promise<void> => {
    await sleep(300)
    const before = events
    await act()
    for (let waited = 0; events === before && waited < 3000; waited += 20) await sleep(20)
    assert.equal(events > before, true, what)
  }
  await hears('page', () => note('a.md', 'x'))
  await hears('agent', () => session('a').write('plan', 'x'))
  await hears('another program, in the library', async () => {
    await mkdir(join(library, 'new'))
    await writeFile(join(library, 'new/b.md'), 'x')
  })
  await hears('another program, in a workspace', () => writeFile(file('plan'), 'y'))
  assert.equal(pictures, 0)
  await hears('a picture', async () => {
    await mkdir(join(library, '.assets'))
    await writeFile(join(library, '.assets/a.png'), 'x')
  })
  await sleep(300)
  assert.equal(pictures > 0, true)
  gone.abort()
  await reading
})
