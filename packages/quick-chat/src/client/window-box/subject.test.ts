/** What the box over the window has in it, and what is left of that once a conversation has it. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Picture } from '../../shared-with-plugins/client/outgoing.ts'
import type { Written } from '../../shared-with-plugins/client/written.ts'
import { zh, type Translate } from '../locales.ts'
import type { DshInput } from '../sending/dsh-input.ts'
import type { GoingComments } from './comments.ts'
import { GatheredStore, type Thing } from './gathered.ts'
import { subjectOf, type InBox } from './subject.ts'

const t: Translate = (key, params = {}) => zh[key].replace(/\{(\w+)\}/g, (_, name: string) => String(params[name]))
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
      leaveOut: (id) => { done.push(`leave out ${id}`) },
      point: ({ address }, id) => { done.push(`point ${address}#${id}`) },
      withoutTools: () => going && 'no tools',
      pack: async ({ address }, rest) => ({ text: `[comments on ${address}]\n\n${rest}`, onSent: async (session) => { done.push(`comments: ${session}`) } }),
    },
    talk: {
      offer: (session, { mention }) => { done.push(`offer ${session}: ${mention}`) },
      quote: (session, text) => { done.push(`quote ${session}: ${text}`) },
      inputOf: session => ({ append: ({ text }: Written) => { done.push(`write ${session}: ${text}`) } }) as DshInput,
    },
    show: (thing) => { done.push(`show ${thing.kind === 'piece' ? thing.piece.text : thing.kind === 'file' ? thing.path : thing.url}`) },
    pictureAt: async path => path.endsWith('.png') ? picture(path) : undefined,
    iconOf: thing => typeof thing === 'string' ? thing : thing.kind,
    tell: (text) => { done.push(`tell: ${text}`) },
  }
  return { gathered, done, subject: () => subjectOf(box, t) }
}
const commented: GoingComments = { address: 'rules', path: '/work/对账规则.md', items: [{ id: 'c1', text: '改成\n三次', passage: '最多 5 次' }, { id: 'c2', text: '这句不用了', passage: undefined }] }

test('all that is in the box can be looked at and taken out, and only comments can go without a word', () => {
  const { gathered, done, subject } = boxWith([pieceOf('/a.ts', '  x'), file('/b.png')], commented)
  const { enclosures, withoutTools } = subject()
  assert.deepEqual(enclosures.map(({ icon, label, spot, title, isEnough }) => [icon, label, spot, title, isEnough]), [
    ['piece', 'a.ts', '第 3 行', 'a.ts 第 3 行\n\n  x', false], ['file', 'b.png', undefined, '/b.png', false],
    ['comments', '改成 三次', undefined, '改成\n三次', true], ['comments', '这句不用了', undefined, '这句不用了', true],
  ])
  // Those there can be many of have one name for all of them, and are told apart by where they are.
  assert.deepEqual(enclosures.map(({ kind, detail }) => [kind?.all('2'), detail]), [['选中 2 处', 'x'], [undefined, '/'], ['批注 2 条', '最多 5 次'], ['批注 2 条', '对账规则.md']])
  for (const { onPress } of enclosures) onPress?.()
  enclosures[0]!.onDrop()
  enclosures[2]!.onDrop()
  assert.deepEqual(done, ['show   x', 'show /b.png', 'show /work/对账规则.md', 'point rules#c1', 'show /work/对账规则.md', 'point rules#c2', 'leave out c1'])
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

test('what is in the box can go to the field of dsh itself, where the user goes on', () => {
  const { gathered, done, subject } = boxWith([file('/a.ts'), { kind: 'site', url: 'https://a.b' }, pieceOf('/b.ts', 'x')], commented)
  const { onHandOver } = subject()
  gathered.add(file('/c.ts'))
  onHandOver!('s')
  // Comments do not go there, and the user is told where they are.
  assert.deepEqual(done, ['offer s: @/a.ts', 'write s: https://a.b ', 'offer s: @/b.ts', 'quote s: x\n\n— 第 3 行', `tell: ${t('window.commentsStay', { name: '对账规则.md' })}`])
  assert.deepEqual(gathered.getSnapshot().things, [file('/c.ts')])
  const without = boxWith([file('/a.ts')])
  without.subject().onHandOver!('s')
  assert.deepEqual(without.done, ['offer s: @/a.ts'])
})

test('what has come by itself is known from what the user has added', () => {
  const { gathered, subject } = boxWith([])
  gathered.open({ kind: 'file', path: '/a.ts', address: '/a.ts' }, { session: undefined, hasMore: false, hasText: false })
  const own = (): (boolean | undefined)[] => subject().enclosures.map(({ isByItself }) => isByItself)
  assert.deepEqual(own(), [true])
  gathered.add(file('/b.ts'))
  assert.deepEqual(own(), [false, false])
})

test('a new conversation is called after what the user says, or what they say it about', async () => {
  const nameOf = async (things: readonly Thing[], going: GoingComments | undefined, text: string): Promise<string> => (await boxWith(things, going).subject().pack(text, () => '')).name
  assert.deepEqual([
    await nameOf([file('/a.ts')], commented, '为什么？\n说说看'), await nameOf([file('/a.ts')], commented, ''), await nameOf([file('/a.ts')], undefined, ''), await nameOf([], undefined, ''),
  ], ['为什么？', '按批注改 对账规则.md', '关于 a.ts', '新会话'])
})
