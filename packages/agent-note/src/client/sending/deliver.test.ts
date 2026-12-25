/** In which order a message goes out, and what holds while it does. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dsh } from '../../../test-setup/dsh.ts'
import { deliver, nameFrom } from './deliver.ts'
import { WordedError } from './failure.ts'
import { enSending, type SendingTranslate } from './words.ts'

const t: SendingTranslate = (key, params = {}) => enSending[key].replace(/\{(\w+)\}/g, (_, name: string) => String(params[name]))
const rest = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve) })

/** A message that says when each step is done, and one that can be held up at one of them. */
function sendingWith(onStep: (step: string) => Promise<void> = async () => {}) {
  const it = dsh([{ id: 's' }])
  const { talk, done } = it
  const run = (): Promise<void> => deliver(talk, '/a', { session: 's' }, async (where) => {
    done.push('begun')
    await onStep('pack')
    return {
      text: `about ${where()}`, name: '',
      onSent: async (session) => {
        done.push(`out of ${where()}`)
        queueMicrotask(() => { done.push('drawn') })
        await onStep('down')
        done.push(`${session} beside ${where()}`)
      },
    }
  }, t)
  return { ...it, run }
}
const move = (talk: ReturnType<typeof dsh>['talk']): void => { talk.move(id => id === '/a' ? '/b' : id) }

test('a message starts at once, takes out what is in it when a conversation has it, and is on its way until the end', async () => {
  const { run, done, talk } = sendingWith(async (step) => { if (step === 'down') assert.equal(talk.sends.of('/a')?.isGoing, true) })
  const all = run()
  assert.deepEqual(done, ['begun'])
  await all
  assert.deepEqual(done, ['begun', 'queue s: about /a', 'out of /a', 'drawn', 's beside /a'])
  assert.equal(talk.sends.of('/a'), undefined)
})

test('a second press sends nothing, also once the subject has gone elsewhere', async () => {
  const { run, talk, done } = sendingWith()
  const first = run()
  await run()
  move(talk)
  assert.equal(talk.begin('/b'), undefined)
  await first
  assert.deepEqual([done.filter(step => step === 'begun').length, done.filter(step => step.startsWith('queue')).length], [1, 1])
})

test('what is sent and put down is about where the subject is by then', async () => {
  for (const [when, steps] of [['pack', ['queue s: about /b', 'out of /b', 's beside /b']], ['down', ['queue s: about /a', 'out of /a', 's beside /b']]] as const) {
    const it: ReturnType<typeof sendingWith> = sendingWith(async (step) => { await rest(); if (step === when) move(it.talk) })
    await it.run()
    assert.deepEqual(it.done.filter(step => step.includes('/')), steps, when)
    assert.deepEqual([...it.talk.sends.getSnapshot()], [])
  }
})

test('a message is not sent when it could not be put together, and all of it stays', async () => {
  const { run, talk, done } = sendingWith(async () => { throw new WordedError('Not saved') })
  await run()
  assert.deepEqual([done, talk.sends.of('/a')], [['begun'], { isGoing: false, failure: 'Not saved' }])
})

test('what could not be put down is said, and nothing is sent again', async () => {
  const { run, talk, done } = sendingWith(async (step) => { if (step === 'down') throw new WordedError('Not noted') })
  await run()
  assert.deepEqual([done.filter(step => step.startsWith('queue')).length, talk.sends.of('/a')], [1, { isGoing: false, failure: 'Not noted' }])
})

test('a conversation that does not take it leaves everything as it was', async () => {
  const { run, talk, done, rows } = sendingWith()
  rows[0]!.archived = true
  await run()
  assert.deepEqual([done, talk.sends.of('/a')], [['begun'], { isGoing: false, failure: enSending['send.error.archived'] }])
})

test('something that is no file goes the same way, with pictures of its own', async () => {
  const { talk, done } = dsh([{ id: 's' }])
  await deliver(talk, 'web:https://x.org', { session: 's' }, async where => ({ text: where(), name: '', pictures: [{ id: 'shot', name: 'shot.png', mediaType: 'image/png', data: '' }] }), t)
  assert.deepEqual(done, ['queue s: [shot.png] web:https://x.org'])
})

test('a new conversation is called after the first line, or something else', () => {
  assert.deepEqual(['', ' \n ', 'One line\r\n\r\nmore', '一'.repeat(30)].map(text => nameFrom(text, 'else')), ['else', 'else', 'One line', `${'一'.repeat(24)}…`])
})
