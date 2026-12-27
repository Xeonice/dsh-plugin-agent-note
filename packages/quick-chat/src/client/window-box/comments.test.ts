/** Which comments are in the box over the window, and that they can be sent from one place at a time. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { CommentsFace, UnsentComments } from '../../../../md-comments/src/shared-with-plugins/client/file-comments.ts'
import { Store } from '../../../../md-comments/src/shared-with-plugins/client/store.ts'
import { WordedError } from '../../shared-with-plugins/client/outgoing.ts'
import { CommentsInBox } from './comments.ts'

/** Comments on one file. Whoever takes them over changes what is known of it, as that plugin does it. */
class Comments extends Store<UnsentComments | undefined> {
  takers = 0
  put(value: UnsentComments | undefined): void { this.set(value) }
  take(by: number): void {
    this.takers += by
    this.set(this.getSnapshot() && { ...this.getSnapshot()! })
  }
}

function plugin(files: Readonly<Record<string, Comments>>, onSent = async (): Promise<void> => {}): CommentsFace {
  return {
    of: address => files[address] ?? new Store<UnsentComments | undefined>(undefined),
    takeOver: (address) => {
      files[address]!.take(1)
      return () => { files[address]!.take(-1) }
    },
    pack: async (address, rest) => ({ text: `${address}: ${rest}`, onSent }),
    withoutTools: () => 'no tools',
  }
}

const file = (address: string) => ({ address, path: `/work/${address}` })
const comments = (count: number, isShown = true): Comments => new Comments({ count, isShown })

test('comments beside a file are in the box while that is open, and nobody else offers to send them', () => {
  const a = comments(2)
  const box = new CommentsInBox()
  box.use(plugin({ a }))
  box.show(file('a'))
  assert.deepEqual([box.getSnapshot(), a.takers], [undefined, 0])
  box.open(true)
  assert.deepEqual([box.getSnapshot(), a.takers, box.withoutTools()], [{ address: 'a', path: '/work/a', count: 2 }, 1, 'no tools'])
  a.put({ count: 3, isShown: true })
  assert.equal(box.getSnapshot()?.count, 3)
  box.open(false)
  assert.deepEqual([box.getSnapshot(), a.takers, box.withoutTools()], [undefined, 0, undefined])
})

test('those that nobody sees stay where they are, until they are shown', () => {
  const a = comments(2, false)
  const box = new CommentsInBox()
  box.use(plugin({ a }))
  box.open(true)
  const leave = box.show(file('a'))
  assert.deepEqual([box.getSnapshot(), a.takers], [undefined, 0])
  a.put({ count: 0, isShown: true })
  assert.equal(box.getSnapshot(), undefined)
  a.put({ count: 1, isShown: true })
  assert.equal(box.getSnapshot()?.count, 1)
  // Once they are in, the user can look at something else.
  leave()
  assert.deepEqual([box.getSnapshot()?.count, a.takers], [1, 1])
  a.put({ count: 0, isShown: true })
  assert.deepEqual([box.getSnapshot(), a.takers], [undefined, 0])
})

test('when the user goes on to another file with comments, the box has those', () => {
  const [a, b] = [comments(1), comments(2)]
  const box = new CommentsInBox()
  box.use(plugin({ a, b }))
  box.open(true)
  const leave = box.show(file('a'))
  box.show(file('b'))
  assert.equal(box.getSnapshot()?.address, 'a')
  leave()
  assert.deepEqual([box.getSnapshot()?.address, a.takers, b.takers], ['b', 0, 1])
})

test('what the user has taken out stays out until the box is opened anew', () => {
  const a = comments(1)
  const box = new CommentsInBox()
  box.use(plugin({ a }))
  box.show(file('a'))
  box.open(true)
  box.leaveOut()
  a.put({ count: 2, isShown: true })
  assert.deepEqual([box.getSnapshot(), a.takers], [undefined, 0])
  box.open(false)
  box.open(true)
  assert.deepEqual([box.getSnapshot()?.count, a.takers], [2, 1])
})

test('until a message with them has got there, they cannot be sent beside the file', async () => {
  const a = comments(1)
  let putDown = (): void => {}
  const box = new CommentsInBox()
  box.use(plugin({ a }, () => new Promise((resolve) => { putDown = resolve })))
  box.show(file('a'))
  box.open(true)
  box.send(true)
  const { text, onSent } = await box.pack(box.getSnapshot()!, 'rest')
  assert.equal(text, 'a: rest')
  box.open(false)
  assert.equal(a.takers, 1)
  box.open(true)
  const done = onSent('s')
  // The message is there, so they are gone from the box at once.
  assert.deepEqual([box.getSnapshot(), a.takers], [undefined, 1])
  a.put({ count: 0, isShown: true })
  putDown()
  await done
  box.send(false)
  assert.deepEqual([box.getSnapshot(), a.takers], [undefined, 0])
})

test('a message that has failed leaves them in the box', () => {
  const a = comments(1)
  const box = new CommentsInBox()
  box.use(plugin({ a }))
  box.show(file('a'))
  box.open(true)
  box.send(true)
  box.send(false)
  assert.deepEqual([box.getSnapshot()?.count, a.takers], [1, 1])
})

test('the box does without that plugin, and with one that comes later or goes', async () => {
  const a = comments(1)
  const box = new CommentsInBox()
  box.show(file('a'))
  box.open(true)
  assert.equal(box.getSnapshot(), undefined)
  box.use({ ...plugin({ a }), pack: () => Promise.reject(new Error('Not saved.')) })
  assert.deepEqual([box.getSnapshot()?.count, a.takers], [1, 1])
  // It says itself what has failed, in the words of the user.
  await assert.rejects(box.pack(file('a'), ''), cause => cause instanceof WordedError && cause.message === 'Not saved.')
  box.use(undefined)
  assert.deepEqual([box.getSnapshot(), a.takers], [undefined, 0])
})
