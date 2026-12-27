/** What an agent is sent, and that the page finds its own part of it again, and nothing else. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findMention, isNotePath, lastOf, mentionOf, messageFor, questionAbout } from './message.ts'
import { enTalk, zhTalk, type TalkTranslate } from '../talk-locales.ts'
import { messageFor as fileMessage, readMessage as readFileMessage } from '../../../../md-comments/src/client/sending/file-message.ts'
import { speak as files } from '../../../../md-comments/test-setup/speak.ts'
import { path as file, threads as fileThreads } from '../../../../md-comments/test-setup/threads.ts'
import { sentPieces } from '../../../../quick-chat/src/client/window-box/sent-pieces.ts'
import type { Anchor } from '../../../../md-editor/src/shared-with-plugins/both/passages.ts'
import type { Message, Thread } from '../../both/contract.ts'
import { readMessage } from '../../both/message.ts'

const speak = (copy: typeof zhTalk): TalkTranslate => (key, params = {}) => copy[key].replace(/\{(\w+)\}/g, (_, name: string) => String(params[name]))
const zh = speak(zhTalk)
const en = speak(enTalk)
const path = '/work/.dsh/notes/发布计划.md'

const passage = (exact: string, more: Partial<Anchor> = {}): Anchor => ({ exact, prefix: '', suffix: '', at: 0, ...more })
const user = (text: string): Message => ({ by: 'user', at: 0, text })
const agent = (text: string, more: Partial<Message> = {}): Message => ({ by: 'agent', at: 0, text, session: 's', ...more })
const thread = (id: string, more: Partial<Thread> = {}): Thread => ({ id, messages: [user(`about ${id}`)], ...more })
/** What the page shows of a message as the user's own words. */
const sentence = (message: string): string | undefined => {
  const parts = readMessage(message)
  assert.ok(parts === undefined || parts.from <= parts.to, message)
  return parts && message.slice(parts.from, parts.to)
}

test('a message names the note, says each comment with its passage, and asks for an answer to each', () => {
  const threads = [thread('k3f1', { passage: passage('灰度 10%，\n观察 30 分钟', { heading: '步骤' }), messages: [user('半小时太短，\n改成一天')] }), thread('9ab0')]
  assert.equal(messageFor({ path, title: '', threads, text: '按批注改 \n' }, zh), `@/work/.dsh/notes/发布计划.md

> 批注 k3f1 · 步骤
> > 灰度 10%，
> > 观察 30 分钟
>
> 半小时太短，
> 改成一天

> 批注 9ab0 · 整篇笔记
>
> about 9ab0

按批注改

${zh('send.closing', { count: 2 })}`)
})

test('what has been answered already is there to understand the rest, but only what is new counts', () => {
  const follow = thread('k3f1', {
    passage: passage('一天', { original: '观察 30 分钟' }),
    messages: [user('改成一天'), agent('改好了。\n要不要更久？', { options: ['一天', '三天'] }), user('三天'), user('周末不算')],
    sent: { session: 's', messages: 2 },
  })
  const seen = thread('0000', { sent: { session: 's', messages: 1 } })
  const message = messageFor({ path, title: '', threads: [seen, follow], text: '' }, zh)
  assert.equal(message, `@/work/.dsh/notes/发布计划.md

> 批注 k3f1 · 一天
> > 一天
> - 批注时这里写的是：观察 30 分钟
> - 我：改成一天
> - Agent：改好了。 要不要更久？（可选：一天 / 三天）
>
> 三天
>
> 周末不算

${zh('send.closing', { count: 1 })}`)
  assert.deepEqual(readMessage(message)?.comments, [{ id: 'k3f1', place: '一天', passage: '一天', text: '三天\n\n周末不算' }])
  assert.equal(sentence(message), '')
  assert.deepEqual(lastOf([seen, follow]), [seen, follow].map(({ id, messages }) => ({ id, at: messages.at(-1)!.at, index: messages.length - 1 })))
})

test('the page finds the user\'s sentence again, whatever is in it', () => {
  const texts = [
    '', 'one line', 'two\nlines', 'a paragraph\n\nand another', '> a quote of their own\n> with two lines\n\nand why', '> 批注 zzzz · 步骤\n>\n> looks like ours',
    '```sh\n> not a quote\n\n# (3) note_comment (x)\n```', '（共 9 条批注。note_comment）\n\nbehind it', '@/other/file.md\n\nsee there', '- list\n- of things\n\n', 'a\r\n\r\nb', '(1 note_comment)',
  ]
  for (const t of [zh, en]) {
    for (const text of texts) {
      const threads = texts.map((said, index) => thread(`t${index}`, { ...index % 2 === 0 ? { passage: passage(text === '' ? 'x' : text) } : {}, messages: [user(said === '' ? 'x' : said.trim())] }))
      const message = messageFor({ path, title: '', threads, text }, t)
      const plain = (said: string): string => said.replaceAll('\r\n', '\n').trim()
      assert.equal(sentence(message), plain(text))
      assert.deepEqual(readMessage(message)?.comments.map(({ id, text: told }) => [id, told]), texts.map((said, index) => [`t${index}`, plain(said) || 'x']))
      assert.equal(readMessage(message)?.comments[0]?.passage, plain(text) || 'x')
    }
  }
})

test('a passage keeps its lines, and a very long one is cut', () => {
  const read = (exact: string): string | undefined => readMessage(messageFor({ path, title: '', threads: [thread('a', { passage: passage(exact) })], text: 'x' }, en))?.comments[0]?.passage
  assert.equal(read('one\n\n  > two\nthree'), 'one\n\n  > two\nthree')
  assert.equal(read('字'.repeat(5000)), `${'字'.repeat(2000)}…`)
})

test('no sign is cut in half', () => {
  for (const at of [1999, 2000]) {
    const message = messageFor({ path, title: '', threads: [thread('a', { passage: passage(`${'字'.repeat(at)}🙂🙂`, { original: `${'字'.repeat(at - 1400)}🙂🙂` }) })], text: 'x' }, zh)
    assert.ok(message.isWellFormed())
    assert.ok(questionAbout({ passage: `${'字'.repeat(at)}🙂🙂` }).isWellFormed())
  }
})

test('what is quoted calls no skill, and what the user says now may', () => {
  const message = messageFor({
    path, title: '跑 /compact 之前', text: 'then /commit',
    threads: [thread('a', {
      passage: passage('先跑 /compact 再说\n/review\n见 /etc/hosts 和 a/b', { heading: '用 /plan', original: '/old' }),
      messages: [user('/first'), agent('/second one'), user('/third')], sent: { session: 's', messages: 2 },
    })],
  }, zh)
  // As dsh looks for them.
  assert.deepEqual([...message.matchAll(/(^|\s)\/([a-z0-9]+(?:-[a-z0-9]+)*)(?=\s|$)/g)].map(match => match[2]), ['third', 'commit'])
  assert.match(message, /《跑 `\/compact` 之前》/)
  assert.match(message, /^> > 先跑 `\/compact` 再说\n> > `\/review`\n> > 见 \/etc\/hosts 和 a\/b$/m)
  assert.equal(readMessage(message)?.comments[0]?.text, '/third')
  assert.equal(questionAbout({ passage: '跑 /compact', heading: '/plan' }), '跑 `/compact`\n\n— `/plan`')
})

test('text that is not from here is left alone', () => {
  const message = messageFor({ path, title: '', threads: [thread('a'), thread('b')], text: 'do it' }, zh)
  assert.ok(readMessage(message))
  const others = [
    '', 'hello', '> 批注 a · 步骤\n>\n> x', `${message}\n\nmore`, `${message}（一共两条）`, ` ${message}`, message.replace('共 2 条', '共 3 条'), message.replace('> 批注 b', '> 意见 b'),
    message.replace('>\n> about b', '> about b'), message.replace('> about a', 'about a'), message.replace(/\n\n(?=（)/, '\n'), message.slice(message.indexOf('>')), message.replace('note_comment', 'note'),
    `${path}\n\n（共 1 条批注。note_comment）`, `@${path}\n\n（共 1 条批注。note_comment）`,
  ]
  for (const text of others) assert.equal(readMessage(text), undefined, text)
})

test('a sentence alone follows the name of the note, on the same line', () => {
  assert.equal(messageFor({ path, title: '', threads: [], text: ' look at this\r\nand that \n' }, zh), `@${path} look at this\nand that`)
  assert.equal(messageFor({ path, title: '', threads: [], text: ' ' }, zh), `@${path}`)
  assert.equal(readMessage(messageFor({ path, title: '', threads: [], text: 'look at this' }, zh)), undefined, 'dsh shows it as it is')
})

test('what the note is called is said behind the sentence, and is not taken for a part of it', () => {
  const title = '发布计划（v2）：灰度 10%'
  const asked = [{ passage: '先停写' }]
  assert.equal(messageFor({ path, title, threads: [], text: 'look at this' }, zh), `@${path} look at this\n\n${zh('send.title', { title })}`)
  for (const t of [zh, en]) {
    for (const [threads, asking, text] of [[[], [], 'one\n\ntwo'], [[], [], ''], [[], asked, 'why?'], [[], asked, ''], [[thread('a')], [], 'do it'], [[thread('a')], [], ''], [[thread('a'), thread('b')], asked, '']] as const) {
      const [plain, titled] = ['', title].map(title => messageFor({ path, title, threads, asked: asking, text }, t))
      assert.ok(titled!.includes(title))
      const parts = readMessage(titled!)!
      const [mine, expected] = [titled!.slice(parts.from, parts.to), threads.length === 0 ? plain! : sentence(plain!)]
      assert.equal(mine, expected)
      assert.deepEqual(parts.comments, readMessage(plain!)?.comments ?? [])
    }
  }
  for (const title of ['有 "引号" 和《书名号》', '（括号）', '（这篇笔记的标题是《a》。）', '$& $1', 'two\nlines', '0.3.1 的 note_comment']) {
    assert.equal(sentence(messageFor({ path, title, threads: [thread('a')], text: 'do it' }, zh)), 'do it', title)
    assert.equal(sentence(messageFor({ path, title, threads: [], text: 'do it' }, en)), `@${path} do it`, title)
  }
  const message = messageFor({ path, title, threads: [], text: 'do it' }, zh)
  for (const other of [message.slice(1), ` ${message}`, `${message}\n\nmore`, `${message}more`, message.replace('\n\n', '\n'), message.replace('标题', '名字')]) assert.equal(readMessage(other), undefined, other)
})

test('a passage the user asks about stands before the sentence, and is none of the comments', () => {
  const asked = [{ passage: '先停写，\n\n再迁移', heading: '步骤' }, { passage: '跑 /compact' }]
  const quotes = '> 先停写，\n>\n> 再迁移\n>\n> — 步骤\n\n> 跑 `/compact`'
  assert.equal(messageFor({ path, title: '', threads: [], asked, text: 'why?' }, zh), `@${path}\n\n${quotes}\n\nwhy?`)
  assert.equal(messageFor({ path, title: '', threads: [], asked, text: '' }, zh), `@${path}\n\n${quotes}`)
  const message = messageFor({ path, title: '', threads: [thread('a')], asked, text: 'why?' }, zh)
  assert.deepEqual(readMessage(message)?.comments, [{ id: 'a', place: '整篇笔记', text: 'about a' }])
  assert.equal(sentence(message), `${quotes}\n\nwhy?`)
})

test('a file is written the way dsh reads it', () => {
  assert.equal(mentionOf('/a/b.md'), '@/a/b.md')
  assert.equal(mentionOf('/My notes/b.md'), '@"/My notes/b.md"')
  assert.equal(mentionOf('/a/"b".md'), '`/a/"b".md`')
  for (const odd of ['/My notes/b.md', '/a/"b".md', 'C:\\notes\\b.md']) {
    assert.equal(sentence(messageFor({ path: odd, title: '', threads: [thread('a')], text: 'do it' }, en)), 'do it', odd)
  }
})

test('a question starts with the passage it is about', () => {
  assert.equal(questionAbout({ passage: ' 先停写，\n再迁移 ', heading: '步骤' }), '先停写，\n再迁移\n\n— 步骤')
  assert.equal(questionAbout({ passage: '先停写' }), '先停写')
})

test('a note of the user is found in a sentence, and other files are not', () => {
  const library = '/home/data/dsh-plugin-agent-note/notes'
  for (const path of [`${library}/20261224-090000000.md`, `${library}/工作 计划/a.md`, 'C:\\data\\dsh-plugin-agent-note\\notes\\a.md']) {
    const mention = mentionOf(path)
    for (const [before, after] of [['', ''], ['看看 ', '。谢谢'], ['@/project/README.md ', ' then'], ['line\n', '\nline']] as const) {
      const text = `${before}${mention}${after}`
      assert.deepEqual(findMention(text, 0), { path, start: before.length, end: before.length + mention.length }, text)
      assert.equal(findMention(text, before.length + 1), undefined)
    }
  }
  for (const text of ['', `${library}/a.md`, `mail@${library}/a.md`, '@/project/notes/a.md', `@${library}/a.txt`, `@${library}/a.mdx`]) assert.equal(findMention(text, 0), undefined, text)
  assert.equal(findMention(`@${library}/a.md @${library}/b.md`, 5)?.path, `${library}/b.md`)
})

test('comments on notes and on files are told apart, though they look the same', () => {
  for (const [ours, theirs] of [[zh, files.zh], [en, files.en]] as const) {
    assert.equal(readMessage(fileMessage(file, fileThreads, theirs)), undefined)
    for (const title of ['', 'Plan']) assert.equal(readFileMessage(messageFor({ path: file, title, threads: fileThreads, text: '' }, ours)), undefined)
  }
})

test('what is quoted from a note is no piece for the box over the window, whatever the heading it is under is called', () => {
  const pieces = sentPieces(isNotePath)
  for (const heading of ['第 3 页', 'lines 2–4', 'Q4!A2', 'Done!']) {
    const text = messageFor({ path: '/home/data/dsh-plugin-agent-note/notes/1.md', title: '读书', threads: [], asked: [{ passage: '第一句', heading: '序' }, { passage: '记下的这一句', heading }], text: '展开说说' }, zh)
    assert.equal(pieces.match(text, 0, {} as never), undefined, heading)
  }
})
