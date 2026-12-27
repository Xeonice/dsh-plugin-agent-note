/** The lines of Markdown that some words on the page have come from. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { linesInSource } from './lines-in-source.ts'

const SOURCE = `---
title: Rules
---

# The **rules**

Every day at [two](https://example.com/a_(b)) we compare \`orders\`
and statements. &amp; more

1. First thing
2. Second thing, see ![a chart](chart.png)
- [x] done with it

| who | what |
| --- | --- |
| Ann | pays |

\`\`\`ts
const map: Map<string, number> = new Map()
\`\`\`

The end. The end.
`

const from = (words: string) => linesInSource(SOURCE, words)

test('words are found behind the marks around them', () => {
  assert.deepEqual(from('The rules'), { from: 5, to: 5 })
  assert.deepEqual(from('at two we compare orders and statements'), { from: 7, to: 8 })
  assert.deepEqual(from('statements. & more'), { from: 8, to: 8 })
})

test('lists, tables and code show less or more than is written', () => {
  assert.deepEqual(from('First thing\nSecond thing, see'), { from: 10, to: 11 })
  assert.deepEqual(from('done with it'), { from: 12, to: 12 })
  assert.deepEqual(from('who\twhat\nAnn\tpays'), { from: 14, to: 16 })
  assert.deepEqual(from('const map: Map<string, number> = new Map()'), { from: 19, to: 19 })
})

test('no line is better than one that may be wrong', () => {
  assert.equal(from('The end'), undefined)
  assert.equal(from('not in there'), undefined)
  assert.equal(from('…'), undefined)
})
