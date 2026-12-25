/** What an agent gets when the user sends comments on a file, and that the page shows that message as what it is. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { messageFor, nameOf, readMessage } from '../src/client/file-message.ts'
import { en, zh } from '../src/client/locales.ts'
import { sentComments } from '../src/client/user-text.ts'
import { TOOL } from '../src/shared.ts'
import type { Thread } from '../src/threads.ts'
import { messageFor as noteMessage, readMessage as readNoteMessage } from '../../../src/client/message.ts'
import { enTalk, zhTalk, type TalkTranslate } from '../../../src/client/talk-locales.ts'
import { speak } from './speak.ts'

const path = '/w/docs/plan.md'
const threads: Thread[] = [
  { id: 'k3f1', passage: { exact: '两周', prefix: '', suffix: '', at: 3, heading: '步骤' }, messages: [{ by: 'user', at: 1, text: '两周够吗？\n\n账单是月结的' }] },
  {
    id: 'b2c4', sent: { session: 's', messages: 2 },
    messages: [{ by: 'user', at: 1, text: '谁来决定' }, { by: 'agent', at: 2, text: '写谁？', outcome: 'question', options: ['甲', '乙'] }, { by: 'user', at: 3, text: '甲' }],
  },
]
const match = (text: string, from = 0) => sentComments.match(text, from, {} as never)

test('an agent gets the file, the comments with what was said before, and what to do with them', () => {
  assert.equal(messageFor(path, threads, speak.zh), [
    '@/w/docs/plan.md', '',
    '> 批注 k3f1 · 步骤', '> > 两周', '>', '> 两周够吗？', '>', '> 账单是月结的', '',
    '> 批注 b2c4 · 全文', '> - 我：谁来决定', '> - Agent：写谁？（可选：甲 / 乙）', '>', '> 甲', '',
    '（共 2 条批注。请逐条处理，每条都用 md_comment 按编号答复：改好了用 changed，不改用 declined 并说明理由，需要我来定用 question。）',
  ].join('\n'))
  for (const copy of [zh, en]) assert.ok(copy['send.closing'].includes(` ${TOOL} `) || copy['send.closing'].includes(` ${TOOL}:`))
})

test('the conversation shows the message as its comments, in whichever language it was written', () => {
  for (const [t, whole] of [[speak.zh, '全文'], [speak.en, 'Whole file']] as const) {
    for (const file of [path, '/w/my docs/plan.md', 'C:\\w\\docs\\plan.md']) {
      const message = messageFor(file, threads, t)
      assert.deepEqual(readMessage(message), { path: file, comments: [{ id: 'k3f1', place: '步骤', passage: '两周', text: '两周够吗？\n\n账单是月结的' }, { id: 'b2c4', place: whole, text: '甲' }] })
      assert.deepEqual(match(message), { id: 'mdComments', start: 0, end: message.length, data: readMessage(message) })
      assert.equal(match(message, 1), undefined, 'nothing is left behind it')
    }
  }
  assert.deepEqual([path, '/w/my docs/plan.md', 'C:\\w\\docs\\plan.md', 'plan.md'].map(nameOf), Array(4).fill('plan.md'))
})

test('a text that is not all of such a message is shown as it is', () => {
  const message = messageFor(path, threads, speak.zh)
  for (const text of ['', '看一下 @/w/docs/plan.md', `${message} 快一点`, `先看这个\n\n${message}`, message.replace('共 2 条', '共 3 条'), message.replace('\n\n（共', '\n\n顺便看看别的\n\n（共')]) {
    assert.equal(match(text), undefined, text)
  }
})

test('comments on notes and on files are told apart, though they look the same', () => {
  const t = (copy: typeof zhTalk): TalkTranslate => (key, params = {}) => copy[key].replace(/\{(\w+)\}/g, (_, name: string) => String(params[name]))
  for (const [ours, theirs] of [[speak.zh, t(zhTalk)], [speak.en, t(enTalk)]] as const) {
    assert.equal(readNoteMessage(messageFor(path, threads, ours)), undefined)
    for (const title of ['', 'Plan']) assert.equal(readMessage(noteMessage({ path, title, threads, text: '' }, theirs)), undefined)
  }
})
