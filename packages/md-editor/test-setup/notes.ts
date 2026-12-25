/** Notes as people and agents write them, in Chinese and English, for tests that need many of them. */

/** One block of a note. It stays the same one when it is moved. */
export interface Block {
  readonly id: number
  readonly kind: 'title' | 'text' | 'item' | 'task' | 'row' | 'code'
  /** What it says; the cells of a row. */
  readonly texts: readonly string[]
}

const WHO = ['小王', '小李', 'Anna', 'Tom', '我', 'the agent']
const WHAT = [
  '更新接口文档', '跑一遍回归测试', '发布新版本', '修撤销以后光标乱跳的问题', '把图片存到笔记旁边', '回复用户的 issue', '整理会议纪要', '检查日志里的报错',
  'review the pull request', 'update the changelog', 'check the logs for errors', 'write a test for undo', 'ask for access to the server', 'clean up the old branches',
]
const WHEN = ['今天', '明天', '下周一', '发布之前', '等评审通过以后', 'before Friday', 'after the release', 'next week']
const WHY = ['因为上次在这里出过问题', '否则保存以后会丢内容', '这样 agent 也能看懂', '用户已经问过两次', 'since the old one is too slow', 'or the build breaks again', 'as it was decided in the meeting']
/** Said again and again. */
const HOW = ['待定', '完成', 'TODO', '进行中', '见上文', 'done', 'n/a', '跑测试']

export class Notes {
  readonly #random: () => number
  #last = 0

  constructor(random: () => number) {
    this.#random = random
  }

  pick<Item>(items: readonly Item[]): Item {
    return items[this.below(items.length)]!
  }

  below(end: number): number {
    return Math.floor(this.#random() * end)
  }

  /** Whether something that happens this often happens now. */
  chance(share: number): boolean {
    return this.#random() < share
  }

  sentence(): string {
    const [who, what, when, why] = [this.pick(WHO), this.pick(WHAT), this.pick(WHEN), this.pick(WHY)]
    const number = this.below(90) + 10
    return this.pick([
      `${when}由 ${who} 负责${what}，${why}。`, `${who}：${what}（第 ${number} 项），${why}。`, `${what}要在${when}做完，预计 ${number} 分钟。`,
      `${who} will ${what} ${when}, ${why}.`, `Step ${number}: ${what}, ${why}.`, `It took ${number} minutes to ${what}. ${who} can do the rest ${when}.`,
    ])
  }

  block(kind: Block['kind'] = this.pick(['title', 'text', 'text', 'text', 'item', 'item', 'task', 'task', 'row', 'row', 'code'])): Block {
    const short = (): string => this.pick(HOW)
    const texts = kind === 'title' ? [this.chance(0.3) ? this.pick(['背景', '结论', 'Notes', 'Open questions']) : `${this.pick(WHAT)} ${this.below(100)}`]
      : kind === 'text' ? [Array.from({ length: 1 + this.below(4) }, () => this.sentence()).join(this.chance(0.5) ? '' : ' ')]
      : kind === 'item' || kind === 'task' ? [this.chance(0.4) ? short() : this.sentence()]
      : kind === 'row' ? [this.pick(WHAT), this.pick(WHO), short()]
      : [`const step${this.below(100)} = await run('${this.pick(['build', 'test', 'publish'])}')`]
    return { id: this.#last += 1, kind, texts }
  }

  note(length: number): Block[] {
    return Array.from({ length }, () => this.block())
  }

  /** What someone else may do to a note in one go: add, remove, move and reword blocks. */
  rewritten(blocks: readonly Block[]): Block[] {
    const next = [...blocks]
    for (let left = 1 + this.below(4); left > 0; left -= 1) {
      const at = this.below(next.length + 1)
      const [block] = this.chance(0.7) ? next.splice(at, 1) : []
      if (block === undefined) next.splice(at, 0, ...this.note(1 + this.below(2)))
      else if (this.chance(0.4)) next.splice(this.below(next.length + 1), 0, block)
      else if (this.chance(0.5)) next.splice(at, 0, { ...block, texts: block.texts.map((text, cell) => cell === 0 ? this.reworded(text) : text) })
    }
    return next
  }

  reworded(text: string): string {
    const at = this.below(text.length)
    return this.chance(0.5) ? `${text} ${this.sentence()}` : `${text.slice(0, at)}${this.pick(['新的', ' better ', '（改）'])}${text.slice(at)}`
  }
}

/** The blocks as Markdown. */
export function markdownOf(blocks: readonly Block[]): string {
  return blocks.map(({ kind, texts }, at) => {
    const isFirst = blocks[at - 1]?.kind !== kind
    switch (kind) {
      case 'title': return `\n## ${texts[0]!}\n`
      case 'text': return `\n${texts[0]!}\n`
      case 'item': return `${isFirst ? '\n' : ''}- ${texts[0]!}\n`
      case 'task': return `${isFirst ? '\n' : ''}- [ ] ${texts[0]!}\n`
      case 'row': return `${isFirst ? '\n| 事项 | 谁 | 状态 |\n| --- | --- | --- |\n' : ''}| ${texts.join(' | ')} |\n`
      case 'code': return `\n\`\`\`ts\n${texts[0]!}\n\`\`\`\n`
    }
  }).join('').trimStart()
}
