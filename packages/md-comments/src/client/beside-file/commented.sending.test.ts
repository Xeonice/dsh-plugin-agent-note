/** Sending the comments on a file, to the conversation beside it or by somebody else: what gets there, that it gets there once, and what the user hears when it does not. */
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
  // As the column does that shows them.
  const leave = commented.follow()
  await commented.refresh()
  const send = async (to: Pick<Conversations, 'send'>, session = 's', prepare = async () => {}): Promise<unknown> => {
    commented.onPage = { path: '/w/plan.md', prepare }
    await commented.send(to, session, speak.zh)
    const { sending } = commented.getSnapshot()
    return sending?.isGoing === false ? sending.cause : sending
  }
  /** Somebody else sends them, with something of their own. */
  const pack = (rest = '', prepare = async () => {}) => {
    commented.onPage = { path: '/w/plan.md', prepare }
    return commented.pack(rest, speak.zh)
  }
  return { host, commented, leave, send, pack }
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

test('they are left to whoever takes them over, until the last of those is done', async () => {
  const { commented } = await file(comment('a'))
  const isTaken = (): boolean => commented.getSnapshot().isTaken
  assert.equal(isTaken(), false)
  const [one, two] = [commented.takeOver(), commented.takeOver()]
  assert.equal(isTaken(), true)
  one()
  one()
  assert.equal(isTaken(), true, 'the other one still has them')
  two()
  assert.equal(isTaken(), false)
})

test('somebody else gets the same message, and what they have to say goes with it', async () => {
  const { conversations, got } = dsh({ s: {} })
  const { host, commented, send, pack } = await file(comment('a'), comment('b'))
  const { text, onSent } = await pack()
  const { text: more } = await pack(' look at this\n')
  assert.deepEqual(host.changes, [], 'nobody has got it yet')
  await onSent('other')
  assert.deepEqual(host.changes, [{ kind: 'sent', session: 'other', threads: [{ id: 'a', index: 0, at: 1 }, { id: 'b', index: 0, at: 1 }] }])
  assert.deepEqual(commented.getSnapshot().now?.threads.map(({ sent }) => sent?.session), ['other', 'other'])
  host.threads = [comment('a'), comment('b')]
  await commented.refresh()
  await send(conversations)
  assert.equal(got[0], `queue s: ${text}`)
  assert.equal(more, text.replace('\n\n（共', '\n\nlook at this\n\n（共'))
})

test('nothing is packed when the file could not be saved', async () => {
  const { pack } = await file(comment('a'))
  await assert.rejects(pack('', async () => { throw new Error('conflict') }), reasonOf('unsaved'))
})

test('a comment that is made while a message is on its way goes with the next one', async () => {
  const { host, commented, pack } = await file(comment('a'))
  const { onSent } = await pack()
  host.threads = [...host.threads, comment('b')]
  await commented.refresh()
  await onSent('s')
  assert.deepEqual(host.threads.map(({ sent }) => sent?.session), ['s', undefined])
  const { text } = await pack()
  assert.match(text, /批注 b [^]*共 1 条/)
  assert.doesNotMatch(text, /批注 a/)
})

test('what is being sent from beside the text is waited for, and not packed as well', async () => {
  const { conversations, got } = dsh({ s: {} })
  const { host, send, pack } = await file(comment('a'))
  const sent = send(conversations)
  const packed = pack('and this')
  await sent
  assert.equal(got.length, 1)
  assert.equal((await packed).text, '@/w/plan.md\n\nand this')
  await (await packed).onSent('other')
  assert.equal(host.threads[0]!.sent?.session, 's')
  await assert.rejects(pack(' '), reasonOf('nothing'))
})

test('when somebody else could not put down what was sent, that is done before the next message, wherever it is sent from', async () => {
  const { conversations, got } = dsh({ s: {} })
  const { host, commented, send, pack } = await file(comment('a'))
  const { onSent } = await pack()
  host.failing = 2
  await onSent('other')
  assert.equal(host.threads[0]!.sent?.session, 'other', 'a later try has done it')
  host.threads = [comment('a')]
  await commented.refresh()
  const again = await pack()
  host.failing = 3
  await assert.rejects(again.onSent('other'), reasonOf('unnoted'))
  const { sending } = commented.getSnapshot()
  assert.ok(sending?.isGoing === false && reasonOf('unnoted')(sending.cause), 'it is said beside the text as well')
  assert.equal(await send(conversations), undefined)
  assert.deepEqual([got, host.threads[0]!.sent?.session], [[], 'other'])
})

test('of two messages that could not be put down, neither is forgotten', async () => {
  const { host, commented, pack } = await file(comment('a'))
  const one = await pack()
  host.threads = [...host.threads, { ...comment('b'), messages: [{ by: 'user', at: 2, text: 'b' }] }]
  await commented.refresh()
  const two = await pack()
  host.failing = 6
  await assert.rejects(one.onSent('x'))
  await assert.rejects(two.onSent('y'))
  await assert.rejects(pack(), reasonOf('nothing'))
  assert.deepEqual(host.threads.map(({ sent }) => sent !== undefined), [true, true])
})

test('without the text on the page, what others did to them since is asked for first', async () => {
  const { host, leave, pack } = await file(comment('a'), comment('b'))
  leave()
  host.threads = [{ ...comment('a'), resolved: true }, comment('b')]
  const { text } = await pack()
  assert.match(text, /^@\/w\/plan\.md\n\n> 批注 b [^]*共 1 条/)
})
