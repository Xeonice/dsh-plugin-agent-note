/** Working with the text in dsh's message field: with what stands for files in it, and with commands. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dsh, type Row } from '../../../test-setup/dsh.ts'
import type { Reference } from '../../shared-with-plugins/client/written.ts'
import type { InputTriggers, Talk } from './conversations.ts'
import type { DshInput } from './dsh-input.ts'

const file = (name: string, offset: number): Reference => ({ source: 'reference', ref: name, label: name, appearance: 'file', offset, length: name.length + 1, clipboardText: `@${name}` })

/** @param commands - what comes of a line that begins with one of these. */
function fieldOf(row: Partial<Row>, commands?: Record<string, Awaited<ReturnType<InputTriggers['adjudicate']>>>): { input: DshInput; talk: Talk; row: Row; done: string[] } {
  const own: Row = { id: 's', ...row }
  const { talk, done } = dsh([own])
  talk.hold('s')
  if (commands !== undefined) {
    talk.triggers = {
      sessionOf: () => ({
        arbitrate: () => 'pass',
        serializeReference: async (_, ref) => `</w/${ref}>`,
        adjudicate: async line => commands[line.split(' ')[0]!],
      }),
    }
  }
  return { input: talk.inputOf('s'), talk, row: own, done }
}

test('something is added on a line of its own, and what stands for a file is still in its place', () => {
  const { input, row } = fieldOf({ draft: 'see @a.ts ', references: [file('a.ts', 4)] })
  input.append({ text: 'and @b.ts', references: [file('b.ts', 4)] })
  assert.equal(row.draft, 'see @a.ts\nand @b.ts')
  assert.deepEqual(input.written.references, [file('a.ts', 4), file('b.ts', 14)])
  input.append({ text: ' \n', references: [] })
  assert.equal(row.draft, 'see @a.ts\nand @b.ts')
})

test('in an empty field, that is all there is', () => {
  const { input, row } = fieldOf({ draft: '\n' })
  input.append({ text: '@b.ts', references: [file('b.ts', 0)] })
  assert.deepEqual([row.draft, input.written.references], ['@b.ts', [file('b.ts', 0)]])
})

test('an agent gets the files by where they are, and without what knows that, as the user sees them', async () => {
  const written = { text: 'compare @a.ts with @b.ts!', references: [file('a.ts', 8), file('b.ts', 19)] }
  assert.equal(await fieldOf({}, {}).input.say(written), 'compare </w/a.ts> with </w/b.ts>!')
  assert.equal(await fieldOf({}).input.say(written), written.text)
})

test('dsh does what it can do with a command, and all else is for the agent', async () => {
  const known = { '/model': 'handled', '/plan': { claim: {} } } as unknown as Parameters<typeof fieldOf>[1]
  const comesOf = (draft: string, phase?: string, commands = known) => fieldOf({ draft, ...phase === undefined ? {} : { phase } }, commands).input.command()
  assert.deepEqual([await comesOf('/model'), await comesOf('/plan it'), await comesOf('/nothing'), await comesOf('see /model')], ['done', 'forAgent', undefined, undefined])
  assert.equal(await comesOf('it', 'claimed'), 'forAgent')
  assert.equal(await fieldOf({ draft: '/model' }).input.command(), undefined, 'nothing knows commands')
})

test('only what can be a command is looked at', () => {
  const mayBe = (row: Partial<Row>): boolean => fieldOf(row).input.mayBeCommand
  assert.deepEqual([mayBe({ draft: ' /plan' }), mayBe({ draft: 'x', phase: 'claimed' }), mayBe({ draft: 'a/b' }), mayBe({})], [true, true, false, false])
})

test('a command has run once the field is empty, and has not when dsh gives it back', async () => {
  const { input, done } = fieldOf({ draft: '/compact' })
  assert.equal(await input.run(), true)
  assert.deepEqual([done, input.isBusy], [['submit s: /compact'], false])
  const refused = fieldOf({ draft: '/compact', refuses: { code: 'x', message: 'no' } })
  assert.equal(await refused.input.run(), false)
  assert.equal(refused.row.draft, '/compact')
})
