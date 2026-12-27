/** An answer of an agent that says "changed" does not go on saying so once the user has taken that back. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { changeThreads } from '../../../../md-comments/src/shared-with-plugins/host/thread-changes.ts'
import { Remarks } from '../../../../md-editor/src/client/comments-and-changes/remarks.ts'
import { openWith } from '../../../../md-editor/test-setup/remarks.ts'
import type { Message, Thread } from '../../both/contract.ts'
import { Reverts } from './reverts.ts'

const PLAN = '# 计划\n\n先观察一周再说。\n\n然后全量发布。\n\n- 每天看一次日志\n- 每天看一次报警\n'
const DONE = '# 计划\n\n先观察三天再说。\n\n然后分批发布。\n\n- 每周看一次日志\n- 每周看一次报警\n'

const user: Message = { by: 'user', at: 1, text: 'a comment' }
const answer: Message = { by: 'agent', at: 2, text: 'done', session: 's', outcome: 'changed' }
/** A comment on a part of the note, or on all of it, that a conversation has got. */
const thread = (id: string, exact?: string, messages: readonly Message[] = [user, answer]): Thread =>
  ({ id, messages, sent: { session: 's', messages: messages.length }, ...exact === undefined ? {} : { passage: { exact, prefix: '', suffix: '', at: 0 } } })

/** A note that an agent has changed, open beside comments on it. */
function opened(comments: readonly Thread[], now = DONE) {
  let threads = comments
  let before = PLAN
  const remarks = new Remarks()
  const { editor, theirs, type } = openWith(remarks, PLAN)
  remarks.comment(threads.flatMap(({ id, passage }) => passage === undefined ? [] : [{ id, anchor: passage }]))
  const write = (now: string): void => { theirs(now, before) }
  write(now)
  const reverts = new Reverts()
  const text = (): string => editor.state.doc.textBetween(0, editor.state.doc.content.size, '\n')
  const changes = () => remarks.getSnapshot().changes
  return {
    changes, text, type,
    /** An agent writes the note anew. */
    write,
    /** Take back the changes that have added one of these, or all of them. */
    revert: (...added: readonly string[]) => {
      const was = remarks.getSnapshot()
      const ids = added.map((added) => {
        const change = changes().find(change => change.added.includes(added))
        assert.ok(change !== undefined, `${added} is not among ${changes().map(({ added }) => added).join(', ')}`)
        return change.id
      })
      remarks.revert(added.length === 0 ? undefined : ids)
      reverts.add(threads, was, remarks.getSnapshot())
    },
    undo: () => { editor.commands.undo(); remarks.compare(before) },
    redo: () => { editor.commands.redo(); remarks.compare(before) },
    /** The user has seen it all, and the note says this now. */
    accept: (now: string) => {
      const was = remarks.getSnapshot()
      before = now
      remarks.compare(undefined)
      reverts.accept(threads, was)
    },
    /** Or what was changed for one comment, without which the note would say this. */
    acceptOne: (id: string, rest: string) => {
      const was = remarks.getSnapshot()
      before = rest
      remarks.compare(before)
      reverts.accept(threads, was, id)
    },
    /** The user adds something and sends it, or an agent answers. */
    say: (id: string, message: Message) => {
      threads = threads.map(thread => thread.id === id ? { ...thread, messages: [...thread.messages, message], sent: { session: 's', messages: thread.messages.length + 1 } } : thread)
    },
    /** By comment, what the answers in it say once the note is saved, and how many changes that took. */
    said: () => {
      const due = reverts.due(threads, remarks.getSnapshot())
      for (const change of due) ({ threads } = changeThreads(threads, { kind: 'revert', ...change }))
      assert.deepEqual(reverts.due(threads, remarks.getSnapshot()), [], 'it is told once')
      return Object.fromEntries(threads.map(({ id, messages }) => [id, messages.flatMap(({ by, outcome, reverted }) => by === 'agent' ? [reverted === true ? 'reverted' : outcome] : []).join(', ')]))
    },
  }
}

test('taking back a change is about the comment on that text, and no other one', () => {
  const { revert, said } = opened([thread('week', '观察一周'), thread('all', '全量发布'), thread('whole')])
  assert.deepEqual(said(), { week: 'changed', all: 'changed', whole: 'changed' })
  revert('三天')
  assert.deepEqual(said(), { week: 'reverted', all: 'changed', whole: 'changed' })
  revert('分批')
  assert.deepEqual(said(), { week: 'reverted', all: 'reverted', whole: 'changed' })
})

test('a comment that some of its changes are left of still says that something has changed', () => {
  const { changes, revert, said } = opened([thread('both', '每天看一次日志\n每天看一次报警')])
  assert.equal(changes().filter(({ added }) => added.includes('周')).length, 2)
  revert('周')
  assert.deepEqual(said(), { both: 'changed' })
  revert('周')
  assert.deepEqual(said(), { both: 'reverted' })
})

test('with nothing left, what was changed for the whole note or elsewhere is gone too', () => {
  const threads = [thread('week', '观察一周'), thread('whole'), thread('elsewhere', '计划')]
  const gone = { week: 'reverted', whole: 'reverted', elsewhere: 'reverted' }
  const all = opened(threads)
  all.revert()
  assert.deepEqual(all.said(), gone)
  const { changes, revert, said } = opened(threads)
  while (changes().length > 1) {
    revert(changes().at(-1)!.added)
    assert.equal(said().whole, 'changed')
  }
  revert(changes()[0]!.added)
  assert.deepEqual(said(), gone)
})

test('it is about the last answer that says "changed", and about none in a comment that is closed', () => {
  const { revert, said } = opened([
    thread('twice', '观察一周', [user, answer, { ...user, at: 3 }, { ...answer, at: 4 }, { ...user, at: 5 }]),
    thread('declined', '观察一周', [user, answer, { ...user, at: 3 }, { ...answer, at: 4, outcome: 'declined' }]),
    thread('asked', '观察一周', [user, { ...answer, outcome: 'question' }]),
    { ...thread('closed', '观察一周'), resolved: true },
    // What this one says was changed can have been accepted since.
    thread('gone on', undefined, [user, answer, { ...user, at: 3 }]),
  ])
  revert()
  assert.deepEqual(said(), { twice: 'changed, reverted', declined: 'reverted, declined', asked: 'question', closed: 'changed', 'gone on': 'changed' })
})

test('an undo makes an answer true again, and a redo untrue', () => {
  const { revert, undo, redo, said } = opened([thread('week', '观察一周'), thread('all', '全量发布'), thread('whole')])
  revert('三天')
  said()
  revert()
  assert.deepEqual(said(), { week: 'reverted', all: 'reverted', whole: 'reverted' })
  undo()
  assert.deepEqual(said(), { week: 'reverted', all: 'changed', whole: 'changed' })
  redo()
  assert.deepEqual(said(), { week: 'reverted', all: 'reverted', whole: 'reverted' })
  undo()
  undo()
  assert.deepEqual(said(), { week: 'changed', all: 'changed', whole: 'changed' })
})

test('several changes that are taken back for one comment come back together', () => {
  const { changes, revert, undo, said } = opened([thread('both', '先观察一周再说。\n然后全量发布。')])
  const count = changes().length
  revert('三天', '分批')
  assert.deepEqual([said(), changes().length], [{ both: 'reverted' }, count - 2])
  undo()
  assert.deepEqual([said(), changes().length], [{ both: 'changed' }, count])
})

test('an agent that makes the same change again has not undone anything', () => {
  const { revert, write, say, said, changes } = opened([thread('week', '观察一周'), thread('all', '全量发布')])
  revert()
  assert.deepEqual(said(), { week: 'reverted', all: 'reverted' })
  say('week', { ...user, at: 3 })
  write(PLAN.replace('一周', '三天'))
  say('week', { ...answer, at: 4 })
  assert.equal(changes().length, 1)
  assert.deepEqual(said(), { week: 'reverted, changed', all: 'reverted' })
})

test('an undo counts also when an agent has written something else in between', () => {
  const { revert, undo, write, text, said } = opened([thread('week', '观察一周')], PLAN.replace('一周', '三天'))
  revert()
  assert.deepEqual(said(), { week: 'reverted' })
  write(PLAN.replace('全量', '分批'))
  assert.deepEqual(said(), { week: 'reverted' })
  undo()
  assert.match(text(), /三天[^]*分批/)
  assert.deepEqual(said(), { week: 'changed' })
})

test('an undo of something older does not count when what was taken back is not there any more', () => {
  const { revert, type, undo, redo, write, text, said } = opened([thread('week', '观察一周')])
  type('新的')
  revert('三天')
  assert.deepEqual(said(), { week: 'reverted' })
  write(DONE.replace('# ', '# 新的').replace('先观察三天再说。\n\n', ''))
  undo()
  assert.doesNotMatch(text(), /新的|观察/)
  assert.deepEqual(said(), { week: 'reverted' })
  redo()
  assert.match(text(), /新的/)
  assert.deepEqual(said(), { week: 'reverted' })
})

test('an answer that comes only after its change was taken back is not true from the start', () => {
  const late = opened([thread('week', '观察一周', [user]), thread('all', '全量发布', [user]), thread('log', '看一次日志', [user]), { id: 'new', messages: [user] }])
  // One after the other, while the agent and the user write elsewhere.
  late.revert('三天')
  late.type('新的')
  late.write(DONE.replace('# ', '# 新的').replace('三天', '一周').replace('报警', '警报'))
  late.revert('分批')
  assert.deepEqual(late.said(), { week: '', all: '', log: '', new: '' })
  for (const id of ['week', 'all', 'log']) late.say(id, answer)
  assert.deepEqual(late.said(), { week: 'reverted', all: 'reverted', log: 'changed', new: '' })
  late.undo()
  assert.deepEqual(late.said(), { week: 'reverted', all: 'changed', log: 'changed', new: '' })
})

test('an agent that has done something else before it answers is right, and what it did can be taken back in turn', () => {
  const { revert, undo, write, say, said } = opened([thread('week', '观察一周', [user]), thread('whole', undefined, [user])])
  revert()
  write(PLAN.replace('一周', '十天'))
  say('week', answer)
  say('whole', answer)
  assert.deepEqual(said(), { week: 'changed', whole: 'changed' })
  revert()
  assert.deepEqual(said(), { week: 'reverted', whole: 'reverted' })
  undo()
  assert.deepEqual(said(), { week: 'changed', whole: 'changed' })
})

test('what is back before it was saved is not taken back, also once it is accepted', () => {
  const { revert, write, accept, said } = opened([thread('week', '观察一周'), thread('whole')])
  revert()
  // The agent had written once more, and the user has chosen its text over their own.
  write(DONE.replace('报警', '警报'))
  assert.deepEqual(said(), { week: 'changed', whole: 'changed' })
  accept(DONE.replace('报警', '警报'))
  assert.deepEqual(said(), { week: 'changed', whole: 'changed' })
})

test('what the user has accepted is not taken back with a later change at the same place', () => {
  const { revert, write, say, accept, said } = opened([thread('week', '观察一周'), thread('whole')])
  say('week', { ...user, at: 3 })
  accept(DONE)
  write(DONE.replace('三天', '五天'))
  revert()
  assert.deepEqual(said(), { week: 'changed', whole: 'changed' })
  say('week', { ...answer, at: 4 })
  assert.deepEqual(said(), { week: 'changed, reverted', whole: 'changed' })
})

test('what the user has accepted for one comment is not taken back with the rest', () => {
  const { revert, acceptOne, changes, said } = opened([thread('week', '观察一周'), thread('all', '全量发布')])
  const count = changes().length
  acceptOne('week', PLAN.replace('一周', '三天'))
  assert.equal(changes().length, count - 1)
  revert()
  assert.deepEqual(said(), { week: 'changed', all: 'reverted' })
})
