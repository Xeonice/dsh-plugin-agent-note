/** What the box over the window has in it, and what is left of that once a conversation has it. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Picture } from '../sending/conversations.ts'
import { zhTalk, type TalkTranslate } from '../../../../agent-note/src/client/talk-locales.ts'
import type { GoingComments } from './comments.ts'
import { GatheredStore, type Thing } from './gathered.ts'
import { subjectOf, type InBox } from './subject.ts'

const t: TalkTranslate = (key, params = {}) => zhTalk[key].replace(/\{(\w+)\}/g, (_, name: string) => String(params[name]))
const file = (path: string): Thing => ({ kind: 'file', path, address: path })
const pieceOf = (path: string, text: string): Thing => ({ kind: 'piece', piece: { origin: { kind: 'file', path, address: path }, text, where: { kind: 'lines', from: 3, to: 3 } } })
const picture = (id: string): Picture => ({ id, name: id, mediaType: 'image/png', data: '' })

function boxWith(things: readonly Thing[], going?: GoingComments) {
  const done: string[] = []
  const gathered = new GatheredStore()
  for (const thing of things) gathered.add(thing)
  const box: InBox = {
    root: '/work',
    gathered,
    comments: {
      getSnapshot: () => going,
      leaveOut: () => { done.push('leave out') },
      withoutTools: () => going && 'no tools',
      pack: async ({ address }, rest) => ({ text: `[comments on ${address}]\n\n${rest}`, onSent: async (session) => { done.push(`comments: ${session}`) } }),
    },
    show: (thing) => { done.push(`show ${thing.kind === 'piece' ? thing.piece.text : thing.kind === 'file' ? thing.path : thing.url}`) },
    pictureAt: async path => path.endsWith('.png') ? picture(path) : undefined,
    iconOf: thing => typeof thing === 'string' ? thing : thing.kind,
  }
  return { gathered, done, subject: () => subjectOf(box, t) }
}
const commented: GoingComments = { address: 'rules', path: '/work/对账规则.md', count: 2 }

test('all that is in the box can be looked at and taken out, and only comments can go without a word', () => {
  const { gathered, done, subject } = boxWith([pieceOf('/a.ts', '  x'), file('/b.png')], commented)
  const { enclosures, withoutTools } = subject()
  assert.deepEqual(enclosures.map(({ icon, label, spot, title, isEnough }) => [icon, label, spot, title, isEnough]), [
    ['comments', '批注 2 条', undefined, '/work/对账规则.md', true], ['piece', 'a.ts', '第 3 行', 'a.ts 第 3 行\n\n  x', false], ['file', 'b.png', undefined, '/b.png', false],
  ])
  for (const { onPress } of enclosures) onPress?.()
  enclosures[0]!.onDrop()
  enclosures[1]!.onDrop()
  assert.deepEqual(done, ['show /work/对账规则.md', 'show   x', 'show /b.png', 'leave out'])
  assert.deepEqual(gathered.getSnapshot().things, [file('/b.png')])
  // Comments are answered with a tool, and all else is not.
  assert.deepEqual([withoutTools, boxWith([file('/a')]).subject().withoutTools], ['no tools', undefined])
})

test('only what dsh can open beside the page can be pressed', () => {
  const said: Thing = { kind: 'piece', piece: { origin: { kind: 'conversation', session: 's', title: '对账' }, text: 'x' } }
  const { enclosures } = boxWith([file('/a.ts'), { kind: 'site', url: 'https://a.b' }, said, pieceOf('/a.ts', 'y')]).subject()
  assert.deepEqual(enclosures.map(({ onPress }) => onPress !== undefined), [true, false, false, true])
})

test('it is the same box whatever is in it', () => {
  assert.equal(boxWith([]).subject().id, boxWith([file('/a')], commented).subject().id)
})

test('a message takes what is in the box, with the pictures themselves, and nothing that is added meanwhile', async () => {
  const { gathered, done, subject } = boxWith([file('/a.png'), file('/b.ts')])
  const { text, pictures, onSent } = await subject().pack('比一比', () => '')
  gathered.add(file('/c.ts'))
  assert.deepEqual([text, pictures], ['@/a.png\n\n@/b.ts\n\n比一比', [picture('/a.png')]])
  await onSent!('s')
  assert.deepEqual([gathered.getSnapshot().things, done], [[file('/c.ts')], []])
})

test('with comments, that plugin writes the message, and hears where it went', async () => {
  const { gathered, done, subject } = boxWith([pieceOf('/work/对账规则.md', 'x')], commented)
  const { text, onSent } = await subject().pack('改', () => '')
  assert.equal(text, '[comments on rules]\n\n> x\n>\n> — 第 3 行\n\n改')
  const sent = onSent!('s')
  // The page draws that at once.
  assert.deepEqual([gathered.getSnapshot().things, done], [[], ['comments: s']])
  await sent
})

test('a new conversation is called after what the user says, or what they say it about', async () => {
  const nameOf = async (things: readonly Thing[], going: GoingComments | undefined, text: string): Promise<string> => (await boxWith(things, going).subject().pack(text, () => '')).name
  assert.deepEqual([
    await nameOf([file('/a.ts')], commented, '为什么？\n说说看'), await nameOf([file('/a.ts')], commented, ''), await nameOf([file('/a.ts')], undefined, ''), await nameOf([], undefined, ''),
  ], ['为什么？', '按批注改 对账规则.md', '关于 a.ts', '新会话'])
})
