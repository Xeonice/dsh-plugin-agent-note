/** Finding dsh's message field in what it draws of a conversation, and nothing else. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement, type ReactElement, type ReactNode } from 'react'
import { canBeWithout, withField } from './dsh-field.ts'

const views = createElement('main', { key: 'views' })
const seat = createElement('div', { 'data-composer-seat': '' } as object, 'field')
const frame = (...inside: ReactNode[]): ReactElement => createElement('div', { 'data-conversation-scroll': '' } as object, ...inside)
const inside = (node: ReactNode): ReactNode => (node as ReactElement<{ children?: ReactNode }>).props.children

test('the field goes, and the conversation stays where it was among the others', () => {
  const rest = withField(frame(undefined, views, seat), () => null) as ReactElement
  assert.equal(rest.type, 'div')
  assert.deepEqual(inside(rest), [undefined, views, null])
})

test('something else can be there in its place', () => {
  assert.deepEqual(inside(withField(frame(views, seat), field => [field, 'more'])), [views, [seat, 'more']])
})

test('what other plugins have put around it stays', () => {
  const around = createElement('section', { id: 'theirs' }, createElement('div', null, frame(views, seat)))
  const rest = withField(around, () => null) as ReactElement<{ id: string }>
  assert.deepEqual([rest.type, rest.props.id], ['section', 'theirs'])
  assert.deepEqual(inside(inside(inside(rest))), [views, null])
})

test('a dsh that has it elsewhere is not taken for one that has none', () => {
  for (const unknown of [undefined, 'text', views, frame(), frame(views), createElement('div', null, views, seat), createElement(() => frame(views, seat))]) assert.equal(withField(unknown, () => null), undefined)
})

test('the box can be without the field from when dsh asks for what is around a conversation, until it is known not to work', () => {
  assert.equal(canBeWithout.getSnapshot(), false)
  const end = canBeWithout.begin()
  assert.equal(canBeWithout.getSnapshot(), true)
  end()
  assert.equal(canBeWithout.getSnapshot(), false)
})
