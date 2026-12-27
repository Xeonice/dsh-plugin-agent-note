/** What was sent is put down beside the note, wherever that is by then. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { WordedError } from '../../../../quick-chat/src/shared-with-plugins/client/outgoing.ts'
import { putDown } from './put-down.ts'

const t = (key: string): string => key

test('it is tried three times, each time where the note is by then', async () => {
  const tried: string[] = []
  const places = ['/a.md', '/a.md', '/b.md']
  await putDown(async (path) => { if (tried.push(path) < 3) throw new Error('moved') }, () => places[tried.length]!, true, t, async () => {})
  assert.deepEqual(tried, places)
})

test('the user hears of it only when the agent would get something twice', async () => {
  let tries = 0
  const fails = async (): Promise<never> => { tries += 1; throw new Error('no') }
  await assert.rejects(putDown(fails, () => '/a.md', true, t, async () => {}), (error: unknown) => error instanceof WordedError && error.message === 'send.unnoted')
  await putDown(fails, () => '/a.md', false, t, async () => {})
  assert.equal(tries, 6)
})
