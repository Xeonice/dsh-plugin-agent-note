/** Which language the name of a code block means. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LANGUAGES } from '../../../test-setup/languages.ts'

test('a fence says its language in many ways', () => {
  const cases: [string | null, string | undefined][] = [
    [null, 'plain'], ['text', 'plain'], ['js', 'javascript'], ['JavaScript', 'javascript'], ['js title="a.js"', 'javascript'], ['js{1,3}', 'javascript'], ['cpp,ignore', 'cpp'],
    ['py:src/a.py', 'python'], ['{.python .numbers}', 'python'], ['C++', 'cpp'], ['c#', 'csharp'], ['zsh', undefined], ['shell', 'shellscript'], ['mermaid', undefined], ['constructor', undefined],
  ]
  for (const [info, id] of cases) {
    const found = LANGUAGES.of(info)
    assert.equal(typeof found === 'object' ? found.id : found, id, String(info))
  }
})
