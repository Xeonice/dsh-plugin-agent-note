/** Which messages a conversation shows as comments on a file. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { speak } from '../../../test-setup/speak.ts'
import { path, threads } from '../../../test-setup/threads.ts'
import { messageFor } from '../sending/file-message.ts'
import { sentComments } from './user-text.ts'

const match = (text: string, from = 0) => sentComments.match(text, from, {} as never)

test('a text that is not all of such a message is shown as it is', () => {
  const message = messageFor(path, threads, speak.zh)
  for (const text of ['', '看一下 @/w/docs/plan.md', `${message} 快一点`, `先看这个\n\n${message}`, message.replace('共 2 条', '共 3 条'), message.replace('\n\n（共', '\n\n顺便看看别的\n\n（共')]) {
    assert.equal(match(text), undefined, text)
  }
})
