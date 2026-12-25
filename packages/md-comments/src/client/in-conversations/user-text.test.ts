/** Which messages a conversation shows as comments on a file, and what of them. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { speak } from '../../../test-setup/speak.ts'
import { path, threads } from '../../../test-setup/threads.ts'
import { messageFor } from '../sending/file-message.ts'
import { sentComments } from './user-text.ts'

const match = (text: string, from = 0) => sentComments.match(text, from, {} as never)

/** What is left of a text for dsh's own rules, with `<n>` where the comments show. */
function shown(text: string): string {
  let said = ''
  for (let from = 0; from < text.length;) {
    const next = match(text, from)
    if (next === undefined) return said + text.slice(from)
    assert.ok(next.id === 'mdComments' && next.start >= from && next.end > next.start, 'dsh refuses any other part')
    const { comments, isAlone } = next.data
    said += text.slice(from, next.start) + (comments.length === 0 ? '' : isAlone ? `<all ${comments.length}>` : `<${comments.length}>`)
    from = next.end
  }
  return said
}

test('the user finds their own words again, and the comments behind them as one thing', () => {
  for (const t of [speak.zh, speak.en]) {
    assert.equal(shown(messageFor(path, threads, t)), '<all 2>')
    for (const rest of ['do it', '@/w/src/a.ts\n\n> return 0\n>\n> — 第 3 行\n\n按批注改', '> only a quote']) assert.equal(shown(messageFor(path, threads, t, rest)), `${rest}<2>`)
  }
})

test('a text that is not such a message is shown as it is', () => {
  const message = messageFor(path, threads, speak.zh)
  for (const text of ['', '看一下 @/w/docs/plan.md', `${message} 快一点`, `先看这个\n\n${message}`, message.replace('共 2 条', '共 3 条'), `${messageFor(path, threads, speak.zh, '改吧')}\n\n快一点`]) {
    assert.equal(match(text), undefined, text)
  }
})
