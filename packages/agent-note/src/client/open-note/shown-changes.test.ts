/** What the user takes back or writes beside the changes of agents leaves the others as they are, from the page to the disk. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Remarks } from '../../../../md-editor/src/client/comments-and-changes/remarks.ts'
import { LoadedText } from '../../../../md-editor/src/client/editor/loaded.ts'
import { OpenDocument } from '../../../../md-editor/src/client/open-file/document.ts'
import { find } from '../../../../md-editor/test-setup/editor.ts'
import { openWith } from '../../../../md-editor/test-setup/remarks.ts'
import { startComments } from '../../../test-setup/comments.ts'
import { ChangesInView, ShownChanges, saveReverts } from './shown-changes.ts'

const A = '先放给百分之五的用户，没有异常就每天翻一倍，直到全量。'
const B = '先在内部环境观察一周，确认没有新的报错再继续。'
const PLAN = `# 灰度发布方案\n\n${A}\n\n${B}\n\n出错就回滚。\n`
const SHORTER = A.replace('直到全量。', '直到全量，周末不动。')
const DONE = PLAN.replace(A, SHORTER).replace(`${B}\n\n`, '')

/** A note that an agent has changed for a comment, open on the page. */
async function opened(change: (note: { path: string } & Awaited<ReturnType<typeof startComments>>) => Promise<unknown>, plan = PLAN) {
  const host = await startComments()
  const path = await host.mine('plan.md', plan)
  await host.change(path, { kind: 'add', text: '精简一下' })
  await host.agent.read(path)
  const done = await host.send(path)
  await change({ ...host, path })
  done()
  await host.before(path, before => before === plan)

  const shown = new ShownChanges()
  const views: (() => Promise<void>)[] = []
  /** What has gone to the Host with each save. */
  const saves: object[] = []
  const file = new OpenDocument(shown.ioFor(path, more => ({
    read: () => host.open(path),
    write: async (text, version) => {
      const body = { ...more(text, version), text, version }
      saves.push(body)
      const saved = await host.fetched<{ version: string }>('note', { path }, { method: 'PUT', body }).catch((error: { code?: string }) => {
        if (error.code !== 'FS_STALE_VERSION') throw error
      })
      return saved?.version
    },
  })), 100_000)
  await file.load()
  const view = () => {
    const remarks = new Remarks()
    const { editor, theirs } = openWith(remarks, file.getSnapshot().text)
    let loaded = new LoadedText(file.getSnapshot().text, editor.schema)
    editor.on('update', () => { file.edit(loaded.edit(editor.state.doc, remarks.original)) })
    const changes = new ChangesInView(remarks)
    shown.show(path, changes)
    /** What the page does when it hears that the note or its margin has changed. */
    const look = async (): Promise<void> => {
      const { before, version } = await host.margin(path)
      assert.equal(version, file.version)
      const { text } = file.getSnapshot()
      if (loaded.text !== text) {
        loaded = new LoadedText(text, editor.schema)
        theirs(text, before)
      }
      changes.compare(before, { text, version })
    }
    views.push(look)
    return {
      editor, remarks,
      /** Type right behind some words. */
      typeBehind: (words: string, text: string): void => { editor.view.dispatch(editor.state.tr.insertText(text, find(editor.state.doc, words) + words.length)) },
      listed: () => remarks.getSnapshot().changes.map(({ removed, added }) => [removed, added]),
      revert: (...words: readonly string[]): void => {
        const ids = remarks.getSnapshot().changes.flatMap(({ id, removed, added }) => words.some(word => `${removed} ${added}`.includes(word)) ? [id] : [])
        assert.equal(ids.length, words.length)
        remarks.revert(ids.length === 0 ? undefined : ids)
      },
    }
  }
  const look = async (): Promise<void> => { for (const look of views) await look() }
  const first = view()
  await look()
  return { ...host, ...first, path, file, saves, view, look, kept: async () => (await host.margin(path)).before }
}

/** Adds to one paragraph and drops the next one. */
const shorten = async ({ agent, path }: { path: string } & Awaited<ReturnType<typeof startComments>>): Promise<void> => {
  await agent.edit(path, A, SHORTER)
  await agent.edit(path, `${B}\n\n`, '')
}

test('of two changes side by side, taking one back leaves the other, whichever it is', async () => {
  for (const word of ['周末', '内部环境']) {
    const { file, kept, listed, look, path, revert, text } = await opened(shorten)
    assert.equal(listed().length, 2)
    const other = listed().filter(([removed, added]) => !`${removed} ${added}`.includes(word))
    revert(word)
    await file.flush()
    assert.equal(await kept(), PLAN)
    await look()
    assert.deepEqual(listed(), other)
    revert()
    await file.flush()
    assert.equal(await text(path), PLAN)
    assert.equal(await kept(), undefined)
  }
})

test('an undo brings a change back as one of the agent, and a redo takes it away', async () => {
  const { editor, file, kept, listed, look, revert } = await opened(shorten)
  revert('周末')
  await file.flush()
  await look()
  editor.commands.undo()
  await file.flush()
  assert.deepEqual([file.getSnapshot().text, await kept()], [DONE, PLAN])
  await look()
  assert.equal(listed().length, 2)
  editor.commands.redo()
  await file.flush()
  assert.equal(await kept(), PLAN)
})

test('what the user writes beside a change stays where it is when that is taken back', async () => {
  const { file, kept, look, path, revert, text, typeBehind } = await opened(shorten)
  typeBehind('周末不动。', '有事找我。')
  await file.flush()
  assert.equal(await kept(), PLAN.replace(A, `${A}有事找我。`))
  // The page has not heard of that yet.
  typeBehind('有事找我。', '真的。')
  await file.flush()
  assert.equal(await kept(), PLAN.replace(A, `${A}有事找我。真的。`))
  await look()
  revert()
  await file.flush()
  assert.equal(await text(path), PLAN.replace(A, `${A}有事找我。真的。`))
  assert.equal(await kept(), undefined)
})

test('what the user writes into a paragraph of an agent is a part of that change', async () => {
  const { file, kept, listed, look, path, revert, text, typeBehind } = await opened(async ({ agent, path }) => {
    await agent.edit(path, '出错就回滚。', '出错就回滚。\n\n每天写一次日志，发到群里。')
  })
  typeBehind('每天写一次', '简短的')
  await file.flush()
  assert.equal(await kept(), PLAN)
  await look()
  assert.deepEqual(listed(), [['', '每天写一次简短的日志，发到群里。']])
  revert()
  await file.flush()
  assert.equal(await text(path), PLAN)
})

test('changes that came since the page has looked are not lost', async () => {
  const { agent, file, kept, look, path, revert, send, change } = await opened(shorten)
  // Another comment, and the agent is done before the page has heard.
  await change(path, { kind: 'add', text: '写明谁来做' })
  const done = await send(path)
  revert('周末')
  await agent.read(path)
  await agent.edit(path, '出错就回滚。', '出错就由 Ann 回滚。')
  done()
  await assert.rejects(file.flush())
  file.takeTheirs()
  await file.sync()
  await look()
  assert.equal(await kept(), PLAN)
  revert('Ann')
  await file.flush()
  assert.equal(await kept(), PLAN)
})

test('in two places at once, the one where the user writes tells what is left', async () => {
  const { file, kept, look, revert, view } = await opened(shorten)
  const other = view()
  await look()
  other.revert('内部环境')
  await file.flush()
  assert.equal(await kept(), PLAN)
  await look()
  revert('周末')
  await file.flush()
  assert.equal(await kept(), undefined)
})

test('a page that knows of other changes than the Host is not taken at its word', async () => {
  const { fetched, kept, open, path } = await opened(shorten)
  const { version } = await open(path)
  const text = DONE.replace('# 灰度', '# 新的灰度')
  await fetched('note', { path }, { method: 'PUT', body: { text, version, was: `${PLAN}还有一段。\n`, before: 'nothing like it' } })
  assert.match(await kept() ?? '', /^# 新的灰度发布方案\n/)
})

test('a list, code or a table at the end that is put back is there once', async () => {
  for (const last of ['- 通知客服。\n- 准备好开关。', '```\nnpm publish\n```', '| 步骤 | 负责人 |\n| --- | --- |\n| 构建 | 小王 |', '> 通知客服。']) {
    const plan = `# 灰度发布方案\n\n${A}\n\n${last}\n`
    const { file, kept, listed, look, path, revert, text } = await opened(async ({ agent, path }) => {
      await agent.call('note_write', { path, content: `# 灰度发布方案\n\n${SHORTER}\n` })
    }, plan)
    assert.equal(listed().length, 2)
    revert(listed()[1]![0]!)
    await file.flush()
    assert.equal(await kept(), plan)
    await look()
    assert.deepEqual(listed(), [['', '，周末不动']])
    revert()
    await file.flush()
    assert.equal(await text(path), plan)
    assert.equal(await kept(), undefined)
  }
})

test('what the user writes at the start of a paragraph of an agent does not get into the heading below', async () => {
  const plan = PLAN.replace(B, `## 观察\n\n${B}`)
  const { editor, file, kept, path, look, revert, text } = await opened(async ({ agent, path }) => {
    await agent.edit(path, '## 观察', '发布前一天通知客服。\n\n## 观察')
  }, plan)
  editor.view.dispatch(editor.state.tr.insertText('注意：', find(editor.state.doc, '发布前一天')))
  await file.flush()
  assert.equal(await kept(), plan)
  await look()
  revert()
  await file.flush()
  assert.equal(await text(path), plan)
})

test('a text that the user keeps over what an agent has written meanwhile has nothing of that in it', async () => {
  const plan = '# 灰度发布方案\n\n先放给百分之五的用户。没有异常就每天翻一倍。直到全量。\n'
  const { agent, change, file, kept, look, path, saves, send, text, typeBehind } = await opened(async () => {}, plan)
  typeBehind('直到全量', '，周末除外')
  await file.flush()
  await change(path, { kind: 'add', text: '再短一点' })
  const done = await send(path)
  typeBehind('百分之五的用户', '（待定）')
  await agent.read(path)
  await agent.edit(path, '没有异常就每天翻一倍。', '')
  await assert.rejects(file.flush())
  await file.keepMine()
  done()
  const mine = plan.replace('直到全量', '直到全量，周末除外').replace('用户', '用户（待定）')
  assert.equal(await text(path), mine)
  assert.equal(await kept(), undefined)
  await look()
  // Nobody has to be told as long as there is nothing to ask, as that would make each save three times as long.
  typeBehind('灰度发布方案', '草稿')
  await file.flush()
  assert.deepEqual(saves.map(save => 'was' in save), [false, false, true, false])
})

test('an undo of taking back is saved before what the user types next', async () => {
  const { editor, file, kept, look, path, remarks, revert, text, typeBehind } = await opened(shorten)
  const end = saveReverts(remarks, file)
  const isSaved = async (expected: string): Promise<void> => {
    // Nobody else saves it.
    for (let tries = 0; tries < 50 && file.getSnapshot().save !== 'saved'; tries += 1) await new Promise(resolve => setTimeout(resolve, 10))
    assert.equal(await text(path), expected)
  }
  revert()
  await isSaved(PLAN)
  await look()
  editor.commands.undo()
  await Promise.resolve()
  typeBehind('出错就回滚', '并通知客服')
  const typed = (text: string): string => text.replace('出错就回滚', '出错就回滚并通知客服')
  await isSaved(typed(DONE))
  assert.equal(await kept(), typed(PLAN))
  await look()
  end()
  revert()
  await Promise.resolve()
  assert.equal(file.getSnapshot().save, 'dirty')
  await file.flush()
})

test('a table that is taken back and comes back is still the one of the agent when the user has typed before', async () => {
  const table = '| 步骤 | 负责人 |\n| --- | --- |\n| 构建 | 小王 |\n\n'
  const { editor, file, kept, listed, look, path, revert, text, typeBehind } = await opened(async ({ agent, path }) => {
    await agent.edit(path, '出错就回滚。', `${table}出错就回滚。`)
  })
  typeBehind('出错就回滚', '并通知客服')
  await file.flush()
  await look()
  const mine = PLAN.replace('出错就回滚', '出错就回滚并通知客服')
  revert()
  await file.flush()
  assert.equal(await text(path), mine)
  await look()
  editor.commands.undo()
  await file.flush()
  assert.equal(await text(path), mine.replace('出错', `${table}出错`))
  assert.equal(await kept(), mine)
  await look()
  assert.equal(listed().length, 1)
})
