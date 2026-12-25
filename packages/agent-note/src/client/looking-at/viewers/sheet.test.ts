/** What is in the cells of a range. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cellsIn } from './sheet.ts'

const ROWS = [
  [{ v: 'name', m: 'name' }, { v: 'amount' }, null],
  [{ v: 'Ann' }, { v: 1200.5, m: '1,200.50' }, null],
  [{ ct: { s: [{ v: 'Bob ' }, { v: '(new)' }] } }, null, { v: 'late\nagain' }],
  [null, null, null],
]

test('cells show what the sheet shows, a tab apart', () => {
  assert.equal(cellsIn('A1:B2', ROWS), 'name\tamount\nAnn\t1,200.50')
  assert.equal(cellsIn('A3:C4', ROWS), 'Bob (new)\t\tlate again')
  assert.equal(cellsIn('B2', ROWS), '1,200.50')
})

test('rows and columns can be there as a whole, or beyond what is written', () => {
  assert.equal(cellsIn('B:B', ROWS), 'amount\n1,200.50')
  assert.equal(cellsIn('2:2', ROWS), 'Ann\t1,200.50')
  assert.equal(cellsIn('AA1:AB9', ROWS), '')
  assert.equal(cellsIn('total', ROWS), '')
})
