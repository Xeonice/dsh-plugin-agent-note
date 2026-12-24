/** What the page shows of the messages the user has sent about notes. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { messageFor, type Outgoing } from '../src/client/message.ts'
import { enTalk, zhTalk, type TalkTranslate } from '../src/client/talk-locales.ts'
import { noteNames, sentComments } from '../src/client/user-text.ts'

const speak = (copy: typeof zhTalk): TalkTranslate => (key, params = {}) => copy[key].replace(/\{(\w+)\}/g, (_, name: string) => String(params[name]))
const path = '/Users/a/.dsh/data/dsh-plugin-agent-note/notes/20261224-090000000.md'
const comments: Outgoing['threads'] = [{ id: 'k3f1', messages: [{ by: 'user', text: 'shorter', at: 1 }] }]

/** Takes a text apart as dsh does: the nearest part first, and of two at the same place the one with the lower order. */
function shown(text: string): string {
  const rules = [sentComments, noteNames].toSorted((a, b) => a.order - b.order)
  let said = ''
  for (let from = 0; from < text.length;) {
    const [next] = rules.map(rule => rule.match(text, from, {} as never)).filter(node => node !== undefined).toSorted((a, b) => a.start - b.start)
    if (next === undefined) return said + text.slice(from)
    assert.ok(next.start >= from && next.end > next.start, 'dsh refuses any other part')
    said += text.slice(from, next.start) + (next.id === 'agentNoteName' ? `<note>${(next.data as { gap?: string }).gap ?? ''}` : (next.data as { comments: unknown[] }).comments.map(() => '<comment>').join(''))
    from = next.end
  }
  return said
}

test('the page shows the sentence of the user, the note and the comments, and nothing that is for the agent only', () => {
  for (const t of [speak(zhTalk), speak(enTalk)]) {
    for (const title of ['', '发布计划（v2）', 'a "b" (c)']) {
      const send = (message: Partial<Outgoing>): string => shown(messageFor({ path, title, threads: [], text: '', ...message }, t))
      assert.equal(send({ text: 'look at this' }), '<note> look at this')
      assert.equal(send({ text: 'two\n\nparagraphs' }), '<note> two\n\nparagraphs')
      assert.equal(send({}), '<note>')
      assert.equal(send({ threads: comments }), '<comment>')
      assert.equal(send({ threads: comments, text: 'do it' }), 'do it<comment>')
      assert.equal(send({ asked: [{ passage: 'this' }], text: 'why?' }), '<note>\n\n> this\n\nwhy?')
    }
  }
})

test('so it does when the user takes a message back into the field and writes on behind it', () => {
  for (const t of [speak(zhTalk), speak(enTalk)]) {
    const [message, picture] = ['look at this', ''].map(text => messageFor({ path, title: '发布计划（v2）', threads: [], text }, t))
    assert.equal(shown(`${message} a bit shorter`), '<note> look at this a bit shorter')
    assert.equal(shown(`${message}\n\n${message}`), '<note> look at this\n\n<note> look at this')
    assert.equal(shown(`${picture} and this`), '<note> and this')
    // It ends as what is left out does.
    for (const end of ['（别超过一百字）', ' (100 words)', ' :)']) {
      assert.equal(shown(`${message}${end}`), `<note> look at this${end}`)
      assert.equal(shown(`${picture}${end}`), `<note>${end}`)
    }
  }
  // All of a message with comments is there again, as the user has what belongs to them in the middle of it.
  const answered = messageFor({ path, title: '', threads: comments, text: 'do it' }, speak(zhTalk))
  assert.equal(shown(`${answered}（别超过一百字）`), `<note>${answered.slice(path.length + 1)}（别超过一百字）`)
  for (const own of ['a\n\n（这篇笔记的标题是什么？）\n\nb', 'a\n\n（这篇笔记的标题是《发布计划》，改成《上线计划》）']) assert.equal(shown(`@${path} ${own}`), `<note> ${own}`)
})
