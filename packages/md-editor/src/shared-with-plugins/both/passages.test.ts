import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Passages, type Anchor, type Found, type Range } from './passages.ts'
import { randomFrom } from '../../../test-setup/editor.ts'
import { Notes, type Block } from '../../../test-setup/notes.ts'

/** A text whose passage is between brackets, and lines with a `#` are headings. */
function marked(source: string): { passages: Passages; text: string; range: Range } {
  const from = source.indexOf('[')
  const to = source.indexOf(']') - 1
  const text = source.replace('[', '').replace(']', '')
  const headings = [...text.matchAll(/^# (.*)$/gm)].map(({ index, 1: words }) => ({ from: index + 2, to: index + 2 + words!.length }))
  return { passages: new Passages(text, headings), text, range: { from, to } }
}

function describe(source: string): Anchor {
  const { passages, range } = marked(source)
  const anchor = passages.describe(range)
  assert.ok(anchor !== undefined)
  // As it comes back from a file.
  return JSON.parse(JSON.stringify(anchor)) as Anchor
}

/** Find what is between brackets in one text in another, where brackets say where it should be. */
function check(source: string, after: string, state: Found['state'] = 'found', original?: string): void {
  const anchor = { ...describe(source), ...original !== undefined && { original } }
  const { passages, range } = marked(after)
  assert.deepEqual(passages.find(anchor), state === 'found' || state === 'changed' ? { state, ...range } : { state }, `${source}\n->\n${after}`)
}

test('says what a passage is and what is around it', () => {
  const source = '# 计划\n先跑测试，\n再[发布 0.3.0]，\n然后写公告。'
  assert.deepEqual(describe(source), { exact: '发布 0.3.0', prefix: '# 计划\n先跑测试，\n再', suffix: '，\n然后写公告。', heading: '计划', at: 9 / 23, line: [1, 1] })
  assert.equal(marked('只有[ \n\u200B\uFFFC ]空格').passages.describe({ from: 2, to: 7 }), undefined)
  assert.equal(new Passages('').describe({ from: 0, to: 0 }), undefined)
  // Spaces at the ends of a selection are not part of it.
  assert.equal(describe('one[ two \n]three').exact, 'two')
})

test('finds text that has not changed, wherever it is now', () => {
  check('alpha [beta] gamma', 'alpha [beta] gamma')
  check('alpha [beta] gamma', 'nothing else is the same\n\n[beta]!')
  check('[第一句]。第二句。', '新的开头。第二句。然后是[第一句]。')
  check('只有[这里]', '[这里]')
  // Wrapped anew, turned into a list, and with an invisible sign or a picture in between.
  check('x [one two three] y', 'x [one\ntwo   three] y')
  check('甲[一二三四]乙', '甲[一二\n三\u200B\uFFFC四]乙')
})

test('tells what is said more than once apart by what is around it', () => {
  check('- 接口：TODO\n- 文档：[TODO]\n- 发布：TODO', '- 新的：TODO\n- 接口：TODO\n- 文档：[TODO]\n- 发布：TODO')
  check('- 接口的说明：待定，下周再看\n- 桌面端的文档：[待定]，等评审以后写\n- 发布：待定，等测试', '- 桌面端的文档：[待定]，等评审以后写\n- 新的一条\n- 接口的说明：待定，下周再看')
  // Only what is far away differs.
  const rows = Array.from({ length: 40 }, () => '跑测试\n完成\n').join('')
  check(`${part}${rows}[跑测试]\n完成\n${rows}${part}`, `新的一行\n${part}${rows}[跑测试]\n完成\n${rows}${part}`)
  // Only the heading does.
  check(`# 桌面端\n${part}[完成]${part}\n# 网页版\n${part}完成${part}`, `# 桌面端\n${part}[完成]${part}\n# 网页版\n${part}完成${part}`)
  // Nothing does, but the text is still the same.
  check('完成\n完成\n[完成]\n完成\n完成', '完成\n完成\n[完成]\n完成\n完成')
})

test('says so when nothing tells which one it was', () => {
  // The one it was on is gone, and others say the same.
  check('- 接口：TODO\n- 文档：[TODO]\n- 发布：TODO', '- 接口：TODO\n- 发布：TODO', 'unsure')
  check('- 接口：TODO\n- 文档：[TODO]', '- 接口：TODO', 'unsure')
  check('先跑一遍测试，然后[发布]。\n先看一遍文档，然后发布。', '先看一遍文档，然后发布。', 'unsure')
  // It was the only one, and now nothing around either is as it was.
  check('把[结果]写进笔记', '另外两处：甲的结果是好的，乙的结果是坏的', 'unsure')
  // A line more among lines that are all the same.
  const same = '完成\n'.repeat(400)
  check(`${same}[完成]\n${same}`, `完成\n${same}完成\n${same}`, 'unsure')
})

test('finds text in other words, and says it has changed', () => {
  check('先跑测试。[发布之前要更新一遍接口文档]，然后写公告。', '先跑测试。[发布之前必须更新接口文档]，然后写公告。', 'changed')
  check('We start small. [The agent writes a note before it stops.] Then we look.', 'We start small. [The agent always writes a short note before it stops.] Then we look.', 'changed')
  check('版本：[0.2.1]，已经发布到 npm。', '版本：[0.2.2]，已经发布到 npm。', 'changed')
  // Whole words, and whole signs.
  check('Please [colour the text] before you go home.', 'Please [recolor the texts] before you go home.', 'changed')
  check('状态灯是 [🟢] 表示一切正常，可以发布。', '状态灯是 [🟡] 表示一切正常，可以发布。', 'changed')
  // Said twice, and only one of them has changed.
  check('甲组的结论是[下周再讨论一次]，由小王记录。\n乙组的结论是下周再讨论一次，由小李记录。', '甲组的结论是[下周二再讨论一次]，由小王记录。\n乙组的结论是下周再讨论一次，由小李记录。', 'changed')
})

test('keeps what was said at first', () => {
  const [before, after] = ['先跑测试。[发布之前更新文档]，然后写公告。', '先跑测试。[发布之前要更新文档]，然后写公告。']
  check(after, after, 'changed', '发布之前更新文档')
  // Back to what it was.
  check(after, before, 'found', '发布之前更新文档')
})

test('tells what has come in the place of a passage, when all around it is as it was', () => {
  const replaced = (source: string, after: string): string | undefined => {
    const { passages, text } = marked(after)
    const [found, other] = [passages.find(describe(source)), passages.replaced(describe(source))]
    assert.ok(!('from' in found), `${source} is found`)
    if ('from' in other) assert.equal(other.state, 'changed')
    return 'from' in other ? text.slice(other.from, other.to) : undefined
  }
  const [before, behind] = ['# 步骤\n旧队列在工作进程重启时会丢消息，九月有客户遇到过两次。两套队列并行跑', '，对比数量。先切账单任务，它最容易重放。账单稳定三天后，再切邮件任务。']
  assert.equal(replaced(`${before}[两周]${behind}`, `${before}满一个账期${behind}`), '满一个账期')
  // At the start and at the end of a text there is nothing on one side.
  assert.equal(replaced(`[两周]${behind}`, `满一个账期${behind}`), '满一个账期')
  assert.equal(replaced(`${before}[两周]`, `${before}满一个账期`), '满一个账期')
  // Another place says the same, but this one does not any more.
  assert.equal(replaced(`${before}[两周]${behind}\n看板再留两周`, `${before}满一个账期${behind}\n看板再留两周`), '满一个账期')
  // Whole words, as elsewhere.
  assert.equal(replaced('Before you go home on Friday evening, please run all the [test]s and tell the others about it.', 'Before you go home on Friday evening, please run all the checks and tell the others about it.'), 'checks')

  // Nothing is there now, or something else around it has changed as well.
  assert.equal(replaced(`${before}[两周]${behind}`, `${before}${behind}`), undefined)
  assert.equal(replaced(`${before}[两周]${behind}`, `${before}满一个账期${behind.replace('对比', '核对')}`), undefined)
  assert.equal(replaced(`${before}[两周]${behind}`, `${before.replace('步骤', '做法')}满一个账期${behind}`), undefined)
  // A part of a line is no other lines.
  assert.equal(replaced(`${before}[两周]${behind}`, `${before}满一个账期。\n\n另起一段${behind}`), undefined)
  // Two places look like it.
  assert.equal(replaced(`${before}[两周]${behind}`, `${before}一个月${behind}\n${before}三个月${behind}`), undefined)
  // Next to nothing is known of it.
  assert.equal(replaced('[两周]', '满一个账期'), undefined)
})

/** So much that what is around a passage in it tells nothing. */
const part = 'x'.repeat(600)

test('tells a passage that has moved from others like it, also in a long note', () => {
  check(`# 桌面端\n${part}[完成]${part}\n# 网页版\n${part}完成${part}`, `新的一行\n# 桌面端\n${part}[完成]${part}\n# 网页版\n${part}完成${part}`)
  {
    const many = Array.from({ length: 1100 }, (_, at) => `第${at}条的\n`).join('')
    const rest = '下面是会上说到的别事，和这两条都没有关系，只是记下来备查。\n'
    check(`${many}就这样[的]吧\n${rest}`, `${many}${rest}就这样[的]吧\n`)
  }
  {
    const same = '完成\n'.repeat(400)
    check(`${same}[完成]\n${same}`, `${same}[完成]\n${same}`)
  }
  {
    const [a, b] = ['It took 10 minutes to 更新接口文档. Tom can do the rest before Friday.', 'It took 80 minutes to 更新接口文档. Anna can do the [rest] 今天.']
    check(`${a}\n${b}\nTODO`, `${b}\n${a}\nTODO`)
  }
})

test('says so when a line much like the removed one is left', () => {
  check('先看桌面端，再看文档，待定，最后告诉小王\n先看桌面端，再看测试，🟢正常，最后告诉[小王]\n接口的进度：🟡有问题\n文档', '先看桌面端，再看文档，待定，最后告诉小王\n接口的进度：🟡有问题\n文档', 'unsure')
  {
    const rest = '\n🟢测试和命令行要一起更新，🔴停了\n🔴🟢测试和文档要一起更新，🟡有问题'
    const before = '🟢正常\n命令行\n接口\n🟢桌面端和测试要一起更新，🔴停了\n先看接口，再看接口，🟡有问题，最后告诉小王\n测试的进度：🟢正常\n先看接口，再看测试，🔴停了，最后告诉小王'
    check(`${before}\n先看接口，[再看测试，🔴停了，最后告诉]小李${rest}\n🟡有问题\n完成了一半\n网页版\n🔴🔴测试和桌面端要一起更新，待定`, `${before}${rest}\n🟡有问题\n网页版\n🔴停了\n文档\n🔴🔴测试和桌面端要一起更新，待定`, 'unsure')
  }
  check('网页版\n🟢🔴接口和网页版要一起更新，待定\n接口的进度：完[成]', '网页文档完成版\n接口\n🔴🟢命令行和文档要一起更新，完成', 'unsure')
  check('待定\n先看桌面端，再看命令行，🟡有问题，最后告诉小王\n完[成]', '待定\n完成\n先看看测试，完成，最后告诉小王', 'unsure')
  check('🔴停了\n桌面端\n接口的进度：完成了一半\n桌面端\n[🔴🔴]网页版和接口要一起更新，完成\n🔴🔴网页版和接口要一起更新，🔴停了\n文档', '网页版\n🔴停了\n桌面端\n接口的进度：完成了一半\n桌面端\n🟢🟡网页版和测试要一起更新，待定，下周再看\n🔴🔴网页版和接口要一起更新，🔴停了\n文档', 'unsure')
  check('接口\n待定，下周再看\n待定，下[周]再看', '接口\n待定，下周再看', 'unsure')
})

const near = ['这一段说明为什么要做批注，以及它和会话之间到底有什么关系，写给第一次看的人，', '，然后再说明保存在哪里，什么时候会被删掉，以及别人改了正文以后它会去哪里。']

test('says so when a part has been copied, or one of two that were the same is gone', () => {
  check(`开头。\n${near[0]}[跑测试]${near[1]}\n结尾。`, `开头。\n${near[0]}跑测试${near[1]}\n中间的一段。\n${near[0]}跑测试${near[1]}\n结尾。`, 'unsure')
  check(`甲\n${part}完成${part}\n乙\n${part}[完成]${part}\n丙`, `甲\n${part}完成${part}\n丙`, 'unsure')
  {
    const same = '完成\n'.repeat(400)
    check(`${same}[完成]\n${same}`, `${same.slice(0, -3)}待定\n完成\n待定\n${same.slice(3)}`, 'unsure')
  }
  check('待定，下周再看\n🟡🔴网页版和测试要一起更新，完成\n待定，下周[再看]\n网页版的进度：完成\n命令行的进度：完成\n网页版\n网页版', '待定，下周再看\n🟡🔴网页版和测试要一起更新，完成\n待定，桌面端更新下周再看\n🟢文档和文档要一起更新，待定，下周再看\n网页版的进度：完成\n命令行的进度：完成\n网页版\n网页版', 'unsure')
  check('先看桌面端，再看网页版，待定，最后告诉小王\n待定\n测试的进度：完成\n待定\n🔴🟡接口和桌面端要一起更新，待定\n[待定]\n接口的进度：🟢正常\n命令行的进度：完成', '先看桌面端，再看网页版，待定，最后告诉小王\n待定\n测试的进度：完成\n待定\n待定\n🔴🟡接口和桌面端要一起更新，待定\n接口的进度：🟢正常\n命令行的进度：完成', 'unsure')
})

test('does not take text that is only much like it for the passage in other words', () => {
  check('桌面端，由小王负责整理。\n桌面端，[由小王负责整理]。\n', '桌面端，由小王一定整理。\n', 'lost')
  check('[先看接口，再看桌]面端，待定，下周再看，最后告诉小王\n网页版', '先看文档，再看桌面端，待定，下周再看，最后告诉小李\n命令行\n先看接口，看桌面端，待定，下周再看，最后告诉小王\n网页版', 'lost')
  check('网页版\n先看接口，再看文档，🔴停了，最后告诉小王\n🟡有问题\n[接口的进度：🟢正常]', '网页版\n先看接口，再看文档，🔴停了，最后告诉小王\n🟡有问题\n🟡有问题\n🟢正常\n接口的进再桌面端度：🟢正常\n命令行\n🟡测试和测试要一起更新，🟡有问题', 'lost')
  {
    const head = '第一段说明为什么要做批注，以及它和会话有什么关系，另外还列出三种不同的做法，每一种都写了优点和缺点，最后选了把批注存在旁边的隐藏文件里，因为这样正文里不会多出任何标记，别的编辑器打开时也看不出来，同步工具照样能用，备份也不会丢，出了问题还可以直接打开来看。'
    const tail = '还没有决定的事情有这些：图片要不要也能批注，表格里跨行选中算一条还是几条，几个人同时改的时候以谁为准，手机上怎么显示右边那一列，这些都要等用户确认以后再写，在那之前先不动代码，只把问题记在这里，下次开会一起过一遍，谁有想法直接写在后面就好，不用另外发消息。'
    const middle = (count: number, what: string): string => Array.from({ length: count }, (_, at) => `${what} ${at * 37}`).join('\n')
    check(`开头。\n[${head}\n${middle(10, '中间说的是第一种做法的细节，编号')}\n${tail}]\n结尾。`, `开头。\n${head}\n${middle(300, 'What others wrote here has nothing to do with it, number')}\n${tail}\n结尾。`, 'lost')
  }
})

test('finds what has only changed in part', () => {
  check('状态：[🟢]。', '状态：[🟡]。', 'changed')
  check('先跑一遍测试，看看结果，[更新接口文档和使用说明]，然后写公告给大家看。', '先跑一遍测试，看看结果，[马上重写接口文档和使用说明]，然后写一个公告给大家看。', 'changed')
})

test('compares a very long passage by its ends, which takes no time', () => {
  const lines = Array.from({ length: 1500 }, (_, at) => `第 ${at} 条：这里写的是内容 ${at * 37}。`)
  const start = performance.now()
  check(`开头。\n[${lines.join('\n')}]\n结尾。`, `开头。\n[${lines.with(700, '换成别的。').join('\n')}]\n结尾。`, 'changed')
  assert.ok(performance.now() - start < 1000, String(performance.now() - start))
})

test('keeps the heading a passage is, and leaves out what stands for a picture', () => {
  assert.equal(describe('开头\n# [计划]\n内容').heading, '计划')
  const { exact, prefix } = describe('前\uFFFC面[一\uFFFC二]')
  assert.deepEqual([exact, prefix], ['一二', '前面'])
})

test('says that text is gone', () => {
  check('先跑测试。[发布之前更新文档]，然后写公告。', '先跑测试。然后写公告。', 'lost')
  check('先跑测试。[发布之前更新文档]，然后写公告。', '', 'lost')
  check('We start small. [The agent writes a note before it stops.] Then we look.', 'We start small. Then we look. The user reads the whole file after lunch.', 'lost')
  assert.deepEqual(new Passages('text').find({ exact: ' ', prefix: '', suffix: '', at: 0 }), { state: 'lost' })
})

test('follows a long passage by its start and end', () => {
  const [head, tail] = ['第一段说明为什么要做批注，以及它和会话有什么关系。', '最后一段列出还没有决定的事情，等用户确认以后再写。']
  const middle = Array.from({ length: 30 }, (_, at) => `第 ${at} 条：这里写的是中间的内容，编号为 ${at * 37}。`)
  const text = (lines: readonly string[], end = tail): string => `开头。\n[${head}\n${lines.join('\n')}\n${end}]\n结尾。`
  check(text(middle), text(middle.toSpliced(12, 3, '这几条合并成一条了。')), 'changed')
  check(text(middle), text(middle, '最后一段列出还没决定的事情，等用户确认了再写。'), 'changed')
  check(text(middle), `开头。\n${middle.slice(0, 5).join('\n')}\n结尾。`, 'lost')
})

interface Laid extends Range {
  readonly block: Block
  readonly cell: number
}

/** The text of blocks, and where each is in it. */
function laid(blocks: readonly Block[]): { readonly text: string; readonly passages: Passages; readonly lines: readonly Laid[] } {
  const lines: Laid[] = []
  let from = 0
  for (const block of blocks) {
    for (const [cell, { length }] of block.texts.entries()) {
      lines.push({ block, cell, from, to: from + length })
      from += length + 1
    }
  }
  const text = blocks.flatMap(({ texts }) => texts).join('\n')
  return { text, passages: new Passages(text, lines.filter(({ block }) => block.kind === 'title')), lines }
}

const bare = (text: string): string => text.replace(/\s/g, '')
const countOf = (text: string, part: string): number => bare(text).split(bare(part)).length - 1

test('puts no passage of a note that others rewrite in the wrong place', () => {
  const tally = { unique: 0, repeated: 0, unsure: 0, gone: 0, astray: 0, copies: 0 }
  for (let round = 1; round <= Number(process.env.FUZZ_ROUNDS ?? 400); round += 1) {
    const notes = new Notes(randomFrom(round))
    const blocks = notes.note(5 + notes.below(40))
    const before = laid(blocks)
    const after = laid(notes.rewritten(blocks))
    for (let left = 10; left > 0; left -= 1) {
      const line = notes.pick(before.lines)
      const from = notes.chance(0.4) ? line.from : line.from + notes.below(line.to - line.from)
      const to = notes.chance(0.4) ? line.to : from + 1 + notes.below(line.to - from)
      const anchor = before.passages.describe({ from, to })
      if (anchor === undefined) continue
      assert.equal(bare(anchor.exact), bare(before.text.slice(from, to)))
      const found = after.passages.find(anchor)
      const place = 'from' in found ? after.lines.find(other => other.from <= found.from && found.to <= other.to) : undefined
      const now = after.lines.find(({ block, cell }) => block === line.block && cell === line.cell)
      if (now === undefined) {
        // It has been removed or reworded. The same words may be new elsewhere, or have been there before in much the same place.
        tally.gone += 1
        if (found.state === 'found' && place?.block.id !== line.block.id) tally.astray += 1
        continue
      }
      const isRepeated = countOf(before.text, anchor.exact) > 1 || countOf(after.text, anchor.exact) > 1
      const start = now.from + from - line.from + before.text.slice(from, to).search(/\S/)
      const what = `round ${round}: ${JSON.stringify(anchor)} -> ${JSON.stringify(found)}`
      if ('from' in found && found.from !== start && place !== undefined && place.block !== line.block && place.block.texts.join() === line.block.texts.join()) tally.copies += 1
      else if ('from' in found) assert.deepEqual([found.state, found.from], ['found', start], what)
      else assert.ok(isRepeated && found.state === 'unsure', what)
      tally[isRepeated ? 'from' in found ? 'repeated' : 'unsure' : 'unique'] += 1
    }
  }
  // Someone wrote a second block with the very words of another one, and moved that.
  assert.ok(tally.copies * 10_000 <= tally.repeated, JSON.stringify(tally))
  assert.ok(tally.astray * 20 <= tally.gone, JSON.stringify(tally))
  assert.ok(tally.unsure * 5 <= tally.repeated, JSON.stringify(tally))
  if (process.env.FUZZ_ROUNDS !== undefined) console.log(tally)
})
