/** What an agent gets when the user sends comments on a file, and that the page can read it again. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { speak } from '../../../test-setup/speak.ts'
import { path, threads } from '../../../test-setup/threads.ts'
import { TOOL } from '../../shared-with-plugins/both/tool.ts'
import { sentComments } from '../in-conversations/user-text.ts'
import { en, zh } from '../locales.ts'
import { messageFor, nameOf, readMessage } from './file-message.ts'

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
