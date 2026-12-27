/** What the page shows of the pieces in a message the user has sent. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Origin, Piece } from '../looking-at/piece.ts'
import { messageFor as noteMessageFor } from '../../../../agent-note/src/client/note-to-agent/message.ts'
import { enTalk, zhTalk, type TalkTranslate } from '../../../../agent-note/src/client/talk-locales.ts'
import type { Thing } from './gathered.ts'
import { messageFor } from './message.ts'
import { sentPieces } from './sent-pieces.ts'

const speak = (copy: typeof zhTalk): TalkTranslate => (key, params = {}) => copy[key].replace(/\{(\w+)\}/g, (_, name: string) => String(params[name]))
const pieceOf = (from: string | Origin, text: string, where?: Piece['where']): Thing => ({
  kind: 'piece', piece: { origin: typeof from === 'string' ? { kind: 'file', path: from, address: from } : from, text, ...where === undefined ? {} : { where } },
})

/** Takes a text apart as dsh does, with what is left to dsh as it is. */
function shown(text: string): string {
  let said = ''
  for (let from = 0; ;) {
    const next = sentPieces.match(text, from, {} as never)
    if (next === undefined) return said + text.slice(from)
    assert.ok(next.id === 'agentNotePiece' && next.start >= from && next.end > next.start, 'dsh refuses any other part')
    said += `${text.slice(from, next.start)}<${next.data.label}>${next.data.gap}`
    from = next.end
  }
}

test('a piece of a file is called by where it is in there, and any other by what it says', () => {
  const things = [
    pieceOf('/a.ts', 'return {\n\n}', { kind: 'lines', from: 77, to: 79 }), pieceOf('/a.ts', 'x', { kind: 'lines', from: 3, to: 3, isAbout: true }),
    pieceOf('/b.xlsx', '1\t2', { kind: 'cells', sheet: '差异 明细', range: 'A2:C5' }), pieceOf({ kind: 'conversation', session: 's', title: '查（原因）' }, '还挂着\n的钱'),
    pieceOf({ kind: 'other', title: 'zsh' }, '$ ls'),
  ]
  const say = (copy: typeof zhTalk): string => shown(messageFor({ things, commented: undefined, text: '为什么？' }, speak(copy)))
  assert.equal(say(zhTalk), '@/a.ts\n\n<第 77–79 行>\n<约第 3 行>\n@/b.xlsx\n\n<差异 明细!A2:C5>\n<还挂着 的钱>\n<$ ls>\n为什么？')
  assert.equal(say(enTalk), '@/a.ts\n\n<lines 77–79>\n<around line 3>\n@/b.xlsx\n\n<差异 明细!A2:C5>\n<还挂着 的钱>\n<$ ls>\n为什么？')
})

test('all of a piece is there for those who want to see it', () => {
  const text = messageFor({ things: [pieceOf('/a.ts', 'return {\n\n  1\n}', { kind: 'lines', from: 77, to: 79 })], commented: undefined, text: '' }, speak(zhTalk))
  const node = sentPieces.match(text, 0, {} as never)
  assert.deepEqual(node?.data, { label: '第 77–79 行', place: '第 77–79 行', text: 'return {\n\n  1\n}', gap: '' })
})

test('other quotes are left to dsh', () => {
  for (const quote of ['> 第 3 行', '> a\n> — 第 3 行', '> a\n>\n> — 第三行', '— 第 3 行', '> a\n>\n> — Done!']) assert.equal(shown(`@/a.ts\n\n${quote}`), `@/a.ts\n\n${quote}`)
  // Nothing says what file that would be in.
  for (const text of ['> a\n>\n> — 第 3 行', '看 @/a.ts\n\n> a\n>\n> — 第 3 行', '@/a.ts\n\n再看：\n\n> a\n>\n> — Sheet1!A2']) assert.equal(shown(text), text)
})

test('what is quoted from a note is under a heading, whatever that is called', () => {
  for (const heading of ['第 3 页', 'lines 2–4', 'Q4!A2', 'Done!']) {
    const text = noteMessageFor({ path: '/home/data/dsh-plugin-agent-note/notes/1.md', title: '读书', threads: [], asked: [{ passage: '第一句', heading: '序' }, { passage: '记下的这一句', heading }], text: '展开说说' }, speak(zhTalk))
    assert.equal(shown(text), text)
  }
})
