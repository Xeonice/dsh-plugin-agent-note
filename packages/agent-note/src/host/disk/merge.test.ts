import assert from 'node:assert/strict'
import { test } from 'node:test'
import { merge } from './merge.ts'

test('what the user writes elsewhere goes into both texts', () => {
  assert.equal(merge('# A\n\none TWO three\n', '# A\n\none TWO three, four\n', '# A\n\none two three\n'), '# A\n\none two three, four\n')
  assert.equal(merge('a\nNEW\nb\n', 'x\na\nNEW\nb\ny\n', 'a\nb\n'), 'x\na\nb\ny\n')
  assert.equal(merge('先用三天，再放开。', '先试用三天，再全部放开。', '先用一周，再放开。'), '先试用一周，再全部放开。')
})

test('text right beside a change of an agent is the user\'s own', () => {
  assert.equal(merge('用三天', '用三天吧', '用一周'), '用一周吧')
  assert.equal(merge('三天够', '就三天够', '一周够'), '就一周够')
  assert.equal(merge('ab NEW cd', 'ab my NEW cd', 'ab cd'), 'ab my cd')
})

test('taking a change of an agent back leaves nothing to take back', () => {
  assert.equal(merge('one TWO three FOUR', 'one two three FOUR', 'one two three four'), 'one two three four')
  assert.equal(merge('one TWO three', 'one two three', 'one two three'), 'one two three')
  assert.equal(merge('keep\nadded\n', 'keep\n', 'keep\n'), 'keep\n')
  assert.equal(merge('keep\n', 'keep\ngone\n', 'keep\ngone\n'), 'keep\ngone\n')
})

test('a correction inside a passage of an agent\'s stays part of it, and a wider change settles it', () => {
  assert.equal(merge('x\nan agent wrote thsi line\ny\n', 'x\nan agent wrote this line\ny\n', 'x\ny\n'), 'x\ny\n')
  assert.equal(merge('one TWO three', 'nothing', 'one two three'), 'nothing')
  assert.equal(merge('a\nb\nNEW\nc\n', 'a\nc\n', 'a\nb\nc\n'), 'a\nc\n')
})

test('a change that is still to be seen can be kept from a wider one', () => {
  // The first says nothing of the week any more, so without that there would be nothing to see.
  assert.equal(merge('for THREE days', 'for ten days, or so', 'for two days'), 'for ten days, or so')
  assert.equal(merge('for THREE days', 'for ten days, or so', 'for two days', true), 'for two days, or so')
  assert.equal(merge('a\nNEW\nb\n', 'x\na\nNEW\nb\ny\n', 'a\nb\n', true), 'x\na\nb\ny\n')
})

test('what the user writes at the start of a line of an agent\'s is a part of it, and nothing the next line starts with', () => {
  const plan = '# 计划\n\n先放一部分。\n\n## 通知客服\n\n发邮件。\n'
  for (const isKept of [false, true]) {
    const added = plan.replace('## 通知', '每天翻一倍。\n\n## 通知')
    assert.equal(merge(added, added.replace('每天', '注意：每天'), plan, isKept), plan)
    const moved = '# 计划\n\n先放一部分。\n\n发邮件，抄送值班的人。\n\n## 通知客服\n'
    assert.equal(merge(moved, moved.replace('发邮件', '注意：发邮件'), plan, isKept), plan)
    // There is another line instead, which could not have anything before it either.
    for (const line of ['## 通知客服', '- 通知客服', '1. 通知客服', '> 通知客服', '| 通知 | 客服 |', '```']) {
      const was = plan.replace('## 通知客服', line)
      const now = plan.replace('## 通知客服', '先告诉大家。')
      assert.equal(merge(now, now.replace('先告诉', '注意：先告诉'), was, isKept), was, line)
    }
  }
  // A paragraph above that line is the user's own, along with the start of the line or not.
  const added = plan.replace('## 通知', '每天翻一倍。\n\n## 通知')
  const mine = plan.replace('## 通知', '我写的。\n\n## 通知')
  assert.equal(merge(added, added.replace('每天', '我写的。\n\n每天'), plan), mine)
  assert.equal(merge(added, added.replace('每天', '我写的。\n\n注意：每天'), plan), mine)
  // Before words that an agent has only put in the place of others, it goes before those.
  assert.equal(merge('三天够了。\n', '也许三天够了。\n', '一周够了。\n'), '也许一周够了。\n')
})

test('lines of the user\'s stay, wherever among those of an agent they are', () => {
  assert.equal(merge('# 清单\n\n- 买菜\n- 订酒店\n- 订机票\n', '# 清单\n\n- 买菜\n- 订酒店\n- 给妈妈打电话\n- 订机票\n', '# 清单\n\n- 买菜\n'), '# 清单\n\n- 买菜\n- 给妈妈打电话\n')
  // Lines that would become one paragraph get apart.
  assert.equal(merge('A.\n\n## New\n\nOne.\n\nTwo.\n\nB.\n', 'A.\n\n## New\n\nOne.\n\nMine.\n\nTwo.\n\nB.\n', 'A.\n\nB.\n'), 'A.\n\nMine.\n\nB.\n')
  assert.equal(merge('A.\n\n- one\n- two\n\nB.\n', 'A.\n\n- one\n- mine\n- two\n\nB.\n', 'A.\n\nB.\n'), 'A.\n\n- mine\n\nB.\n')
  // In the middle of what has replaced something, together with a correction there, and at the end of the text.
  assert.equal(merge('A new\n\ntext of it\n\nB\n', 'A new\n\nMine.\n\ntexts of it\n\nMine too.\n\nB\n', 'An old one\n\nB\n'), 'An old one\n\nMine.\n\nMine too.\n\nB\n')
  assert.equal(merge('A\n\none\n\ntwo', 'A\n\none\n\nmine\n\ntwo', 'A'), 'A\n\nmine\n')
  // An agent's own line somewhere else among them is still the agent's.
  assert.equal(merge('A\n\none\n\ntwo\n\nB\n', 'A\n\ntwo\n\none\n\nB\n', 'A\n\nB\n'), 'A\n\nB\n')
})

test('a paragraph above a line that has lost its start leaves that line whole', () => {
  assert.equal(merge('# 计划\n\n周五不发布。\n', '# 计划\n\n我写的，一段。\n\n周五不发布。\n', '# 计划\n\n另外，周五不发布。\n'), '# 计划\n\n我写的，一段。\n\n另外，周五不发布。\n')
})

test('paragraphs stay whole, whatever an agent does to those around the user\'s', () => {
  let seed = 11
  const random = (below: number): number => { seed = seed * 48271 % 2147483647; return seed % below }
  const letters = '周五下午不发布留给大家看一下灰度百分之十观察三十分钟没有问题再放开，。'
  const write = (): string => `${Array.from({ length: 5 + random(20) }, () => letters[random(letters.length)]).join('')}。`
  for (let round = 0; round < 6000; round += 1) {
    const [sign, gap] = random(3) === 0 ? ['- ', '\n'] : ['', '\n\n']
    const theirs = Array.from({ length: 2 + random(4) }, write)
    const base = [...theirs]
    for (let count = random(3); count >= 0; count -= 1) {
      const at = random(base.length)
      const [text, from] = [base[at]!, random(base[at]!.length)]
      base.splice(at, random(2), ...random(2) === 0 ? [`${text.slice(0, from)}${text.slice(from + random(8))}改`] : Array.from({ length: random(3) + 1 }, write))
    }
    const mine = base.toSpliced(random(base.length + 1), 0, '这一段是我写的，不要动。')
    const noteOf = (paragraphs: readonly string[]): string => `# 计划\n\n${paragraphs.map(text => `${sign}${text}`).join(gap)}\n`
    const merged = merge(noteOf(base), noteOf(mine), noteOf(theirs)).trimEnd().split(/\n+/).slice(1).map(line => line.slice(sign.length))
    assert.deepEqual(merged.filter(text => text !== '这一段是我写的，不要动。'), theirs)
    assert.equal(merged.length, theirs.length + 1)
  }
})

test('many changes of an agent, with some of the user\'s among them', () => {
  const lines = Array.from({ length: 3000 }, (_, at) => `line ${at}, once a week`)
  const base = lines.map((line, at) => at % 2 === 0 ? line : line.replace('week', 'day'))
  const mine = base.with(1500, 'mine').toSpliced(2001, 0, 'mine as well')
  assert.equal(merge(base.join('\n'), mine.join('\n'), lines.join('\n')), lines.with(1500, 'mine').toSpliced(2001, 0, 'mine as well').join('\n'))
})

test('texts of any shape', () => {
  let seed = 7
  const random = (below: number): number => { seed = seed * 48271 % 2147483647; return seed % below }
  const words = ['a', 'b', ' ', ' ', '\n', '\n\n', '一', '周', '天', '，', '- ', '**', '🙂', 'longer']
  const write = (length: number): string[] => Array.from({ length }, () => words[random(words.length)]!)
  const edit = (text: readonly string[], from: number, to: number): string[] => {
    const at = from + random(to - from)
    return text.toSpliced(at, random(Math.min(4, to - at + 1)), ...write(random(4)))
  }
  for (let round = 0; round < 3000; round += 1) {
    const base = write(random(40) + 2)
    const [mine, theirs] = [edit(edit(base, 0, base.length), 0, base.length), edit(edit(base, 0, base.length), 0, base.length)]
    const [b, m, t] = [base.join(''), mine.join(''), theirs.join('')]
    assert.equal(merge(b, m, b), m)
    assert.equal(merge(b, b, t), t)
    assert.equal(merge(b, t, t), t)
    // Changes with a line between them do not touch each other.
    const [upper, lower] = [write(12), write(12)]
    const [upperNow, lowerWas] = [edit(upper, 0, 12), edit(lower, 0, 12)]
    const wall = ['\n=== wall ===\n']
    const join = (...parts: string[][]): string => parts.flat().join('')
    assert.equal(merge(join(upper, wall, lower), join(upperNow, wall, lower), join(upper, wall, lowerWas)), join(upperNow, wall, lowerWas))
  }
})

test('large texts take no time', () => {
  const lines = Array.from({ length: 40_000 }, (_, at) => `line ${at % 50 === 0 ? '' : at} of a note`)
  const base = lines.join('\n')
  const started = performance.now()
  const mine = lines.with(100, 'the user').join('\n')
  assert.equal(merge(base, mine, lines.with(39_000, 'an agent').join('\n')), lines.with(100, 'the user').with(39_000, 'an agent').join('\n'))
  // Nothing in common: all of it is one change.
  merge(base, mine, lines.map(line => [...line].reverse().join('')).join('\n'))
  assert.ok(performance.now() - started < 1500, `${performance.now() - started} ms`)
})
