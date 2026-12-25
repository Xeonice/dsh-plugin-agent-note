/** What a row and a search say of a note. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startAgent } from '../../test-setup/agents.ts'
import { excerptOf, summaryOf } from './summary.ts'

test('a search finds what only the Markdown says, and cuts no sign in half', async () => {
  const { agent, mine } = await startAgent()
  await mine('a.md', `# ${'x'.repeat(118)}🙂🙂\n\n${'y'.repeat(119)}🙂 and [the docs](https://example.com/guide)\n`)
  const [note] = (await agent.list({ query: 'example.com/GUIDE' })).notes
  assert.match(note!.snippet, /the docs\]\(https:\/\/example\.com\/guide\)$/)
  assert.equal(note!.title, `${'x'.repeat(118)}🙂`)
  assert.equal((await agent.list()).notes[0]!.snippet, 'y'.repeat(119))
  for (const query of ['', 'example', 'and']) for (const { title, snippet } of (await agent.list({ query })).notes) assert.ok(`${title}${snippet}`.isWellFormed())
})

test('a row shows text, not Markdown', () => {
  const cases: [string, string, string][] = [
    ['', '', ''],
    ['# Title #1\n\nBody *text* and __more__ `code`.', 'Title #1', 'Body text and more code.'],
    ['---\ntitle: x\n---\n\n> ## Quoted [link](https://a.b)\n', 'Quoted link', ''],
    ['- [ ] milk\n- [x] eggs\n  1. nested', 'milk', 'eggs nested'],
    ['```js\nconst a = 1\n```\n\n---\n\nafter', 'const a = 1', 'after'],
    ['| a | b |\n| - | :-: |\n| 1 | 2 |', 'a b', '1 2'],
    ['snake_case_name and 2 * 3 * 4 = a \\* b', 'snake_case_name and 2 * 3 * 4 = a * b', ''],
    ['# \\*\\*a\\*\\* 这是**重点**，还有\\`代码\\`', '**a** 这是重点，还有`代码`', ''],
    ['见[文档][ref]和脚注[^1]', '见文档和脚注', ''],
    ['# <span style="color:red">重</span>点\n\n<mark>**先看**这里</mark>', '重点', '先看这里'],
    ['<!-- hidden -->\n<https://a.b>\r\n**x', 'https://a.b', '**x'],
    ...['> ```js\n> x\n> ```', '- ```js\n  x\n  ```', '1. ~~~\n   x\n   ~~~'].map((text): [string, string, string] => [text, 'x', '']),
  ]
  for (const [text, title, snippet] of cases) assert.deepEqual(summaryOf(text), { title, snippet }, text)
  assert.equal(excerptOf(`# A\n\n${'x'.repeat(50)}Needle`, 'needle'), `…${'x'.repeat(20)}Needle`)
})
