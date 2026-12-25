/** Where words that were selected once are now. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { placesOf } from './find-again.ts'

const found = (words: string, all: string): readonly string[] => placesOf(words, all).map(({ from, to }) => all.slice(from, to))

test('words are found however the lines break, and in the characters a PDF has for them', () => {
  assert.deepEqual(found('one two\nthree', 'zero one\n  two three four'), ['one\n  two three'])
  assert.deepEqual(found('第一页 final', '在第⼀页ﬁnal里'), ['第⼀页ﬁnal'])
})

test('all places are said, and none for words that are not there', () => {
  assert.deepEqual(placesOf('ab', 'ab cab'), [{ from: 0, to: 2 }, { from: 4, to: 6 }])
  assert.deepEqual(placesOf('x', 'ab'), [])
  assert.deepEqual(placesOf(' \n', 'a b'), [])
})
