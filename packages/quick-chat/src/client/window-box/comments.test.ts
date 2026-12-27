/** Which comments are in the box over the window, and that they can be sent from one place at a time. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { CommentsFace, UnsentComment, UnsentComments } from '../../../../md-comments/src/shared-with-plugins/client/file-comments.ts'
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

function plugin(files: Readonly<Record<string, Comments>>, onSent = async (): Promise<void> => {}, pointed: string[] = []): CommentsFace {
  return {
    of: address => files[address] ?? new Store<UnsentComments | undefined>(undefined),
    takeOver: (address) => {
      files[address]!.take(1)
      return () => { files[address]!.take(-1) }
    },
    pack: async (address, rest, without = []) => ({ text: `${address}${without.map(id => ` -${id}`).join('')}: ${rest}`, onSent }),
    point: (address, id) => { pointed.push(`${address}#${id}`) },
    withoutTools: () => 'no tools',
  }
}

const file = (address: string) => ({ address, path: `/work/${address}` })
const items = (count: number): readonly UnsentComment[] => Array.from({ length: count }, (_, at) => ({ id: `c${at + 1}`, text: `Comment ${at + 1}`, passage: undefined }))
const comments = (count: number, isShown = true): Comments => new Comments({ items: items(count), isShown })
const idsIn = (box: CommentsInBox): readonly string[] | undefined => box.getSnapshot()?.items.map(({ id }) => id)

test('comments beside a file are in the box while that is open, and nobody else offers to send them', () => {
  const a = comments(2)
  const box = new CommentsInBox()
  box.use(plugin({ a }))
  box.show(file('a'))
  assert.deepEqual([box.getSnapshot(), a.takers], [undefined, 0])
  box.open(true)
  assert.deepEqual([box.getSnapshot(), a.takers, box.withoutTools()], [{ address: 'a', path: '/work/a', items: items(2) }, 1, 'no tools'])
  a.put({ items: items(3), isShown: true })
  assert.deepEqual(idsIn(box), ['c1', 'c2', 'c3'])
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
  a.put({ items: [], isShown: true })
  assert.equal(box.getSnapshot(), undefined)
  a.put({ items: items(1), isShown: true })
  assert.deepEqual(idsIn(box), ['c1'])
  // Once they are in, the user can look at something else.
  leave()
  assert.deepEqual([idsIn(box), a.takers], [['c1'], 1])
  a.put({ items: [], isShown: true })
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

test('with comments on two files on the screen, those on the file the box is beside go along', () => {
  const [a, b] = [comments(1), comments(2)]
  const box = new CommentsInBox()
  box.use(plugin({ a, b }))
  box.show(file('a'))
  box.show(file('b'))
  box.open(true, '/work/b')
  assert.deepEqual([box.getSnapshot()?.address, a.takers, b.takers], ['b', 0, 1])
  box.leaveOut('c2')
  box.open(true, '/work/a')
  assert.deepEqual([box.getSnapshot()?.address, a.takers, b.takers], ['a', 1, 0])
  // What is left out is so for as long as the box is there, and one beside nothing keeps what it has.
  box.open(true, '/work/b')
  box.open(true)
  assert.deepEqual([box.getSnapshot()?.address, idsIn(box)], ['b', ['c1']])
})

test('what the user has taken out stays out until the box is opened anew', () => {
  const a = comments(2)
  const box = new CommentsInBox()
  box.use(plugin({ a }))
  box.show(file('a'))
  box.open(true)
  box.leaveOut('c1')
  // A new one goes along all the same.
  a.put({ items: items(3), isShown: true })
  assert.deepEqual([idsIn(box), a.takers], [['c2', 'c3'], 1])
  box.leaveOut('c2')
  box.leaveOut('c3')
  assert.deepEqual([box.getSnapshot(), a.takers], [undefined, 0], 'they can be sent beside the file then')
  box.open(false)
  box.open(true)
  assert.deepEqual([idsIn(box), a.takers], [['c1', 'c2', 'c3'], 1])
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
  a.put({ items: [], isShown: true })
  putDown()
  await done
  box.send(false)
  assert.deepEqual([box.getSnapshot(), a.takers], [undefined, 0])
})

test('a message goes without what the user has taken out, which goes with the next one', async () => {
  const a = comments(2)
  const box = new CommentsInBox()
  box.use(plugin({ a }))
  box.show(file('a'))
  box.open(true)
  box.leaveOut('c1')
  box.send(true)
  const { text, onSent } = await box.pack(box.getSnapshot()!, 'rest')
  assert.equal(text, 'a -c1: rest')
  await onSent('s')
  a.put({ items: items(1), isShown: true })
  box.send(false)
  assert.deepEqual(idsIn(box), ['c1'])
})

test('a comment that has changed is another one to look at, and the box can show where it is', () => {
  const a = comments(1)
  const pointed: string[] = []
  const box = new CommentsInBox()
  box.use(plugin({ a }, undefined, pointed))
  box.show(file('a'))
  box.open(true)
  let told = 0
  box.subscribe(() => { told += 1 })
  a.put({ items: items(1), isShown: true })
  assert.equal(told, 0)
  a.put({ items: [{ ...items(1)[0]!, text: 'Shorter' }], isShown: true })
  assert.deepEqual([told, box.getSnapshot()?.items[0]?.text], [1, 'Shorter'])
  box.point(box.getSnapshot()!, 'c1')
  assert.deepEqual(pointed, ['a#c1'])
})

test('a message that has failed leaves them in the box', () => {
  const a = comments(1)
  const box = new CommentsInBox()
  box.use(plugin({ a }))
  box.show(file('a'))
  box.open(true)
  box.send(true)
  box.send(false)
  assert.deepEqual([idsIn(box), a.takers], [['c1'], 1])
})

test('the box does without that plugin, and with one that comes later or goes', async () => {
  const a = comments(1)
  const box = new CommentsInBox()
  box.show(file('a'))
  box.open(true)
  assert.equal(box.getSnapshot(), undefined)
  box.use({ ...plugin({ a }), pack: () => Promise.reject(new Error('Not saved.')) })
  assert.deepEqual([idsIn(box), a.takers], [['c1'], 1])
  // It says itself what has failed, in the words of the user.
  await assert.rejects(box.pack(file('a'), ''), cause => cause instanceof WordedError && cause.message === 'Not saved.')
  box.use(undefined)
  assert.deepEqual([box.getSnapshot(), a.takers], [undefined, 0])
})
