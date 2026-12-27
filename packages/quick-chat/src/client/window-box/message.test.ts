/** What an agent gets of what the user has gathered over the window, and what that is called on the page. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Origin, Piece } from '../looking-at/piece.ts'
import { en as enCopy, zh as zhCopy, type Translate } from '../locales.ts'
import type { Thing } from './gathered.ts'
import { labelOf, messageFor, quoteOf, type Outgoing } from './message.ts'

const speak = (copy: typeof zhCopy): Translate => (key, params = {}) => copy[key].replace(/\{(\w+)\}/g, (_, name: string) => String(params[name]))
const zh = speak(zhCopy)
const en = speak(enCopy)

const file = (path: string): Thing => ({ kind: 'file', path, address: path })
const pieceOf = (from: string | Origin, text: string, where?: Piece['where']): Thing => ({
  kind: 'piece', piece: { origin: typeof from === 'string' ? { kind: 'file', path: from, address: from } : from, text, ...where === undefined ? {} : { where } },
})
const say = (things: readonly Thing[], text: string, more: Partial<Outgoing> = {}): string => messageFor({ things, commented: undefined, text, ...more }, zh)

test('pieces stand under the file they are from, each file once', () => {
  assert.equal(say([
    pieceOf('/work/fetch-statement.ts', 'return {\n  rows: [],\n\n}', { kind: 'lines', from: 77, to: 79 }),
    pieceOf('/work/对账报告.pdf', '400 条', { kind: 'pages', from: 1, to: 1 }),
    file('/work/差异趋势.png'),
    pieceOf('/work/fetch-statement.ts', 'retryAfter', { kind: 'lines', from: 73, to: 73 }),
  ], ' 是这段造成的吗？\n'), `@/work/fetch-statement.ts

> return {
>   rows: [],
>
> }
>
> — 第 77–79 行

> retryAfter
>
> — 第 73 行

@/work/对账报告.pdf

> 400 条
>
> — 第 1 页

@/work/差异趋势.png

是这段造成的吗？`)
})

test('one thing as a whole stands in front of the sentence', () => {
  assert.equal(say([file('/work/a b.md')], '写短一点'), '@"/work/a b.md" 写短一点')
  assert.equal(say([{ kind: 'site', url: 'https://example.com/' }], '讲了什么？'), 'https://example.com/ 讲了什么？')
  assert.equal(say([], '讲了什么？'), '讲了什么？')
  assert.equal(say([file('/a'), file('/b')], '有什么不同？'), '@/a\n\n@/b\n\n有什么不同？')
  // It is a piece of the same file that stands behind the name.
  assert.equal(say([file('/a'), pieceOf('/a', 'x')], '为什么？'), '@/a\n\n> x\n\n为什么？')
})

test('a piece says where it is as far as that is known', () => {
  const placeOf = (piece: Thing, t = zh): string => messageFor({ things: [piece], commented: undefined, text: '' }, t).split('\n').at(-1)!
  assert.deepEqual([
    placeOf(pieceOf('/a', 'x', { kind: 'lines', from: 3, to: 9, isAbout: true })),
    placeOf(pieceOf('/a', 'x', { kind: 'lines', from: 3, to: 3, isAbout: true }), en),
    placeOf(pieceOf('/a', 'x', { kind: 'pages', from: 2, to: 3 })),
    placeOf(pieceOf('/a', 'x', { kind: 'cells', sheet: 'Sheet1', range: 'A2:C5' })),
    placeOf(pieceOf('/a', 'x', { kind: 'heading', heading: '怎么 办' })),
    placeOf(pieceOf({ kind: 'conversation', session: 's', title: '查\n原因' }, 'x')),
    placeOf(pieceOf({ kind: 'other', title: 'zsh' }, 'x')),
    placeOf(pieceOf('/a', 'x')),
  ], ['> — 约第 3–9 行', '> — around line 3', '> — 第 2–3 页', '> — Sheet1!A2:C5', '> — 怎么 办', '> — 会话「查 原因」里的一段', '> — 终端「zsh」里的一段', '> x'])
})

test('what is quoted calls no skill', () => {
  assert.equal(say([pieceOf({ kind: 'other', title: '/deploy' }, 'run /deploy now')], '/deploy'), '> run `/deploy` now\n>\n> — 终端「/deploy」里的一段\n\n/deploy')
})

test('behind the comments on a file, that is not named again, and what is from it comes first', () => {
  const things = [pieceOf('/b.ts', 'other'), file('/a.md'), pieceOf('/a.md', 'same')]
  assert.equal(say(things, '改', { commented: '/a.md' }), '> same\n\n@/b.ts\n\n> other\n\n改')
  assert.equal(say([file('/a.md')], '', { commented: '/a.md' }), '')
  assert.equal(say([], '改', { commented: '/a.md' }), '改')
})

test('things are called by what they are and where, or by what they say', () => {
  assert.deepEqual([
    labelOf(file('/work/差异趋势.png'), zh),
    labelOf({ kind: 'site', url: 'https://www.example.com/docs/' }, zh),
    labelOf(pieceOf('/work/fetch-statement.ts', 'x', { kind: 'lines', from: 77, to: 79 }), zh),
    labelOf(pieceOf('/work/差异明细.xlsx', 'x', { kind: 'cells', sheet: 'Sheet1', range: 'A2:C5' }), zh),
    labelOf(pieceOf('/work/对账规则.md', '有一页\n没取到', { kind: 'heading', heading: '重试' }), zh),
    labelOf(pieceOf({ kind: 'conversation', session: 's', title: 'Talk' }, '还挂着'), zh),
  ], ['差异趋势.png', 'example.com/docs', 'fetch-statement.ts 第 77–79 行', '差异明细.xlsx Sheet1!A2:C5', '有一页 没取到', '还挂着'])
})

test('a piece can stand by itself, with where it is below it', () => {
  const of = (thing: Thing): string => thing.kind === 'piece' ? quoteOf(thing.piece, en) : ''
  assert.equal(of(pieceOf('/a.pdf', 'one\ntwo', { kind: 'pages', from: 2, to: 3 })), 'one\ntwo\n\n— pages 2–3')
  assert.equal(of(pieceOf('/a.bin', 'one')), 'one')
})
