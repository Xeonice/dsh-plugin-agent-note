import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canOpen, typedAddress } from '../src/client/editor/links.ts'

test('a typed address leads to the site it names', () => {
  const cases: [string, string][] = [
    ['example.com', 'https://example.com'], [' docs.example.com:8080/a?b#c ', 'https://docs.example.com:8080/a?b#c'], ['http://a.b', 'http://a.b'],
    ['mailto:a@b.c', 'mailto:a@b.c'], ['README.md', 'README.md'], ['design.md#goals', 'design.md#goals'], ['docs/example.com', 'docs/example.com'], ['#goals', '#goals'], ['../a.b/c', '../a.b/c'],
  ]
  for (const [typed, address] of cases) assert.equal(typedAddress(typed), address)
  assert.deepEqual(['https://a.b', 'HTTP://a.b', 'mailto:a@b.c', 'README.md', '/a', '//a.b', 'javascript:alert(1)', '', undefined].map(canOpen), [true, true, true, false, false, false, false, false, false])
})
