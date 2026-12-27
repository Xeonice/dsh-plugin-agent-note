/** What other plugins get to do with the comments on a file. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { speak } from '../../test-setup/speak.ts'
import type { FileChange, FileComments } from '../both/contract.ts'
import type { Thread } from '../shared-with-plugins/both/threads.ts'
import { CommentedFiles } from './beside-file/commented.ts'
import { faceOf } from './face.ts'
import { SendError } from './sending/conversation.ts'

const ADDRESS = 'dsh-resource://file/session/s//w/docs/plan.md'
const comment = (id: string, more: Partial<Thread> = {}): Thread => ({ id, messages: [{ by: 'user', at: 1, text: id }], ...more })

function page(...threads: Thread[]) {
  const host = { threads, isNewer: false, isDown: false }
  const answer = (): FileComments => ({ threads: host.threads, record: '/w/docs/.plan.md.comments', ...host.isNewer ? { isNewer: true } : {} })
  const files = new CommentedFiles({
    api: {
      read: async () => answer(),
      change: async (_, change: FileChange) => {
        if (host.isDown) throw new Error('offline')
        if (change.kind === 'sent') host.threads = host.threads.map(thread => change.threads.some(({ id }) => id === thread.id) ? { ...thread, sent: { session: change.session, messages: thread.messages.length } } : thread)
        return answer()
      },
    },
    sourceOf: () => ({ getSnapshot: () => ({ status: 'loading', value: undefined }), subscribe: () => () => {} }),
    isWriting: () => false,
    retryMs: 0,
  })
  const face = faceOf(files, cause => cause instanceof SendError ? `words for ${cause.reason}` : 'other words', speak.zh)
  return { host, face, file: files.at(ADDRESS), unsent: face.of(ADDRESS) }
}

test('others see how many comments there are to send, and whether the column is open', async () => {
  const { host, face, file, unsent } = page(comment('a'), comment('b', { messages: [{ by: 'user', at: 1, text: 'b' }, { by: 'user', at: 2, text: 'b and more' }], passage: { exact: 'the words', prefix: '', suffix: '', at: 0 } }), comment('c', { resolved: true }))
  assert.equal(face.of(ADDRESS), unsent)
  assert.equal(unsent.getSnapshot(), undefined, 'nothing is known yet')
  let heard = 0
  const stop = unsent.subscribe(() => { heard += 1 })
  await file.refresh()
  const items = [{ id: 'a', text: 'a', passage: undefined }, { id: 'b', text: 'b and more', passage: 'the words' }]
  assert.deepEqual(unsent.getSnapshot(), { items, isShown: false })
  file.open()
  assert.deepEqual(unsent.getSnapshot(), { items, isShown: true })
  assert.ok(heard > 0)
  stop()
  // Any other object is news to React, which would draw forever.
  const before = unsent.getSnapshot()
  file.draft({})
  assert.equal(unsent.getSnapshot(), before)
  host.isNewer = true
  await file.refresh()
  assert.deepEqual(unsent.getSnapshot(), { items: [], isShown: true }, 'they can only be read')
  host.threads = []
  await file.refresh()
  assert.equal(unsent.getSnapshot(), undefined)
})

test('others can send them, and get to know what failed as the user is to hear it', async () => {
  const { host, face, unsent } = page(comment('a'))
  const { text, onSent } = await face.pack(ADDRESS, 'look')
  assert.match(text, /^@\/w\/docs\/plan\.md\n\n> 批注 a [^]*\n\nlook\n\n（共 1 条/)
  host.isDown = true
  await assert.rejects(onSent('s'), { message: 'words for unnoted' })
  assert.deepEqual(unsent.getSnapshot(), { items: [{ id: 'a', text: 'a', passage: undefined }], isShown: false })
  host.isDown = false
  await assert.rejects(face.pack(ADDRESS, ''), { message: 'words for nothing' })
  assert.deepEqual(unsent.getSnapshot(), { items: [], isShown: false }, 'it is put down now')
})

test('others can leave some of them out, and have one shown in the text', async () => {
  const { host, face, file, unsent } = page(comment('a'), comment('b'))
  const { text, onSent } = await face.pack(ADDRESS, '', ['a'])
  assert.match(text, /> 批注 b /)
  assert.doesNotMatch(text, /> 批注 a /)
  await onSent('s')
  assert.deepEqual(host.threads.map(({ sent }) => sent?.session), [undefined, 's'])
  assert.deepEqual(unsent.getSnapshot()?.items.map(({ id }) => id), ['a'])
  await assert.rejects(face.pack(ADDRESS, '', ['a']), { message: 'words for nothing' })
  face.point(ADDRESS, 'a')
  const { isOpen, wanted } = file.getSnapshot()
  assert.deepEqual({ isOpen, wanted }, { isOpen: true, wanted: 'a' })
})
