/** Sending the comments on a file to the conversation beside it: what gets there, that it gets there once, and what the user hears when it does not. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sessionFileAddress } from '@deepseek-ai/dsh-util-workspace-path'
import { dsh, reasonOf } from '../../../test-setup/dsh.ts'
import { speak } from '../../../test-setup/speak.ts'
import type { FileChange } from '../../both/contract.ts'
import type { Thread } from '../../shared-with-plugins/both/threads.ts'
import { Conversations } from '../sending/conversation.ts'
import { CommentedFiles } from './commented.ts'

const comment = (id: string, text = id): Thread => ({ id, messages: [{ by: 'user', at: 1, text }] })

/** A file with these comments, whose Host puts down what is sent, unless it is told to fail that often. */
async function file(...threads: Thread[]) {
  const host = { threads, failing: 0, changes: [] as FileChange[] }
  const answer = () => ({ threads: host.threads, record: '/w/.plan.md.comments' })
  const files = new CommentedFiles({
    api: {
      read: async () => answer(),
      change: async (_, change) => {
        host.changes.push(change)
        if (host.failing > 0) {
          host.failing -= 1
          throw new Error('offline')
        }
        if (change.kind === 'sent') host.threads = host.threads.map(thread => change.threads.some(({ id }) => id === thread.id) ? { ...thread, sent: { session: change.session, messages: thread.messages.length } } : thread)
        return answer()
      },
    },
    sourceOf: () => ({ getSnapshot: () => ({ status: 'loading', value: undefined }), subscribe: () => () => {} }),
    isWriting: () => false,
    retryMs: 0,
  })
  const commented = files.at(sessionFileAddress('s', 'plan.md'))
  await commented.refresh()
  const send = async (to: Pick<Conversations, 'send'>, session = 's', prepare = async () => {}): Promise<unknown> => {
    await commented.send(to, session, { path: '/w/plan.md', prepare, t: speak.zh })
    const { sending } = commented.getSnapshot()
    return sending?.isGoing === false ? sending.cause : sending
  }
  return { host, commented, send }
}

test('what the user has said goes out in one message, and is put down as sent', async () => {
  const { conversations, got } = dsh({ s: {} })
  const { host, commented, send } = await file(comment('a'), comment('b'), { ...comment('c'), resolved: true })
  assert.equal(await send(conversations), undefined)
  assert.equal(got.length, 1)
  assert.match(got[0]!, /批注 a [^]*批注 b [^]*共 2 条/)
  assert.deepEqual(host.changes, [{ kind: 'sent', session: 's', threads: [{ id: 'a', index: 0, at: 1 }, { id: 'b', index: 0, at: 1 }] }])
  assert.deepEqual(commented.getSnapshot().now?.threads.map(({ sent }) => sent?.messages), [1, 1, undefined])
  // There is nothing more to say.
  assert.equal(await send(conversations), undefined)
  assert.equal(got.length, 1)
})

test('a second press while the first is under way sends nothing', async () => {
  const { conversations, got } = dsh({ s: {} })
  const { commented, send } = await file(comment('a'))
  const first = send(conversations)
  assert.deepEqual(commented.getSnapshot().sending, { isGoing: true })
  await Promise.all([first, send(conversations)])
  assert.equal(got.length, 1)
})

test('what the user sees is saved first, and nothing goes out when it could not be', async () => {
  const { conversations, got } = dsh({ s: {} })
  const { commented, send } = await file(comment('a'))
  assert.ok(reasonOf('unsaved')(await send(conversations, 's', async () => { throw new Error('conflict') })))
  assert.deepEqual([got, commented.getSnapshot().now?.threads[0]!.sent], [[], undefined])
  // What was put down on the way, like where a passage is by now, is in the message.
  await send(conversations, 's', () => commented.change({ kind: 'add', text: 'x' }).then(async () => { assert.deepEqual(got, []) }))
  assert.equal(got.length, 1)
})

test('when only the answer got lost, sending again does not say it twice', async () => {
  const { conversations, got } = dsh({ s: { silent: 1 }, other: {} })
  const { host, commented, send } = await file(comment('a'))
  assert.match(String(await send(conversations)), /no answer/)
  assert.equal(commented.getSnapshot().now?.threads[0]!.sent, undefined)
  assert.equal(await send(conversations), undefined)
  assert.equal(got.length, 1)
  assert.equal(host.threads[0]!.sent?.session, 's')
})

test('another text and another conversation are another message', async () => {
  const { conversations, got } = dsh({ s: { silent: 2 }, other: {} })
  const { host, commented, send } = await file(comment('a', 'one'))
  await send(conversations)
  host.threads = [comment('a', 'two')]
  await commented.refresh()
  await send(conversations)
  await send(conversations, 'other')
  assert.deepEqual(got.map(text => [text.split(':')[0], /> (one|two)/.exec(text)?.[1]]), [['queue s', 'one'], ['queue s', 'two'], ['queue other', 'two']])
})

test('that they were sent is put down again when that fails, and the same words can be said once more later', async () => {
  const { conversations, got } = dsh({ s: {} })
  const { host, commented, send } = await file(comment('a'))
  host.failing = 2
  assert.equal(await send(conversations), undefined)
  assert.equal(host.changes.length, 3)
  host.threads = [comment('a')]
  await commented.refresh()
  await send(conversations)
  assert.equal(got.length, 2)
})

test('when it cannot be put down, the user hears that, and trying again does not send a second time', async () => {
  const { conversations, got } = dsh({ s: {} })
  const { host, send } = await file(comment('a'))
  host.failing = 3
  assert.ok(reasonOf('unnoted')(await send(conversations)))
  assert.equal(got.length, 1)
  assert.equal(await send(conversations), undefined)
  assert.equal(got.length, 1)
  assert.equal(host.threads[0]!.sent?.session, 's')
})

test('a comment made after one that got there but could not be put down goes out alone', async () => {
  const { conversations, got } = dsh({ s: {} })
  const { host, commented, send } = await file(comment('a'))
  host.failing = 3
  assert.ok(reasonOf('unnoted')(await send(conversations)))
  host.threads = [...host.threads, comment('b')]
  await commented.refresh()
  assert.equal(await send(conversations), undefined)
  assert.equal(got.length, 2)
  assert.match(got[1]!, /批注 b/)
  assert.doesNotMatch(got[1]!, /批注 a/)
  assert.deepEqual(host.threads.map(({ sent }) => sent?.session), ['s', 's'])
})

test('once somebody has put down what got there, the same words can be said once more', async () => {
  const { conversations, got } = dsh({ s: {} })
  const { host, commented, send } = await file(comment('a'))
  host.failing = 3
  await send(conversations)
  // The Host has done it after all, and only its answers got lost.
  host.threads = [{ ...comment('a'), sent: { session: 's', messages: 1 } }]
  await commented.refresh()
  host.threads = [comment('a')]
  await commented.refresh()
  await send(conversations)
  assert.equal(got.length, 2)
})

test('why a message did not go out is forgotten with what it said', async () => {
  const { conversations } = dsh({ s: { refuses: 'too long' } })
  const { host, commented, send } = await file(comment('a'))
  assert.match(String(await send(conversations)), /too long/)
  await commented.refresh()
  assert.ok(commented.getSnapshot().sending !== undefined, 'it is still to be sent')
  host.threads = []
  await commented.refresh()
  assert.equal(commented.getSnapshot().sending, undefined)
})
