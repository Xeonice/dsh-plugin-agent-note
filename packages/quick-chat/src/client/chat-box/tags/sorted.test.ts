import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Enclosure, Kind } from '../../../shared-with-plugins/client/subject.ts'
import { countOf, sorted, tagsIn } from './sorted.ts'

const kind = (id: string): Kind => ({ id, icon: null, all: count => `${id} ${count}` })
const enclosure = (id: string, kind?: Kind): Enclosure => ({ id, icon: null, label: id, isEnough: false, onDrop: () => {}, ...kind && { kind } })

test('files come first, and then each kind once, however they were added', () => {
  const [piece, remark] = [kind('piece'), kind('remark')]
  const all = sorted([enclosure('p1', piece), enclosure('a'), enclosure('r1', remark), enclosure('b'), enclosure('p2', kind('piece'))])
  assert.deepEqual(all.named.map(({ id }) => id), ['a', 'b'])
  assert.deepEqual(all.groups.map(({ kind, items }) => [kind.id, items.map(({ id }) => id)]), [['piece', ['p1', 'p2']], ['remark', ['r1']]])
  assert.equal(tagsIn(all), 4)
  assert.equal(tagsIn(sorted([])), 0)
})

test('a number does not get wider than there is room for', () => {
  assert.deepEqual([1, 99, 100, 4000].map(length => countOf(Array.from({ length }))), ['1', '99', '99+', '99+'])
})
