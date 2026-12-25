/** What of a text is free for a passage the user wants to see. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clearOf, freeOf } from './clear-of.ts'

const edges = (top: number, bottom: number) => ({ top, bottom })
const text = { scrollTop: 500, scrollHeight: 2000, clientHeight: 600 }

test('a passage goes where there is more room, or where the text can go that far', () => {
  assert.deepEqual(freeOf(edges(600, 680), edges(100, 700), edges(900, 920), text), { top: 0, bottom: 100 })
  assert.deepEqual(freeOf(edges(120, 300), edges(100, 700), edges(900, 920), text), { top: 200, bottom: 0 })
  // It is the first line, and the box is over the upper part of the text, with more room below.
  assert.deepEqual(freeOf(edges(300, 380), edges(100, 700), edges(110, 130), { ...text, scrollTop: 0 }), { top: 0, bottom: 400 })
  assert.deepEqual(freeOf(edges(600, 680), edges(100, 700), undefined, text), { top: 0, bottom: 100 })
})

test('the text has that only while it is scrolled, and is scrolled without a box as well', () => {
  const at = (top: number, bottom: number) => ({ getBoundingClientRect: () => edges(top, bottom) })
  const scroller = { ...text, ...at(100, 700), style: { scrollPadding: '' } } as unknown as HTMLElement
  const field = { closest: (name: string) => name === '.agent-note-box' ? at(600, 680) : null } as unknown as Element
  const seen: string[] = []
  const scroll = (): void => { seen.push(scroller.style.scrollPadding) }
  clearOf(field, scroller, undefined, scroll)
  clearOf(null, scroller, undefined, scroll)
  clearOf(field, undefined, undefined, scroll)
  assert.deepEqual([seen, scroller.style.scrollPadding], [['0px 0 100px', '', ''], ''])
})
