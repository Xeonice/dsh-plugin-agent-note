/** What the notes page works out for itself: which list a note is in, in which order, and what a row says. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canOpen, typedAddress } from '../src/client/editor/links.ts'
import { AGENTS, Library, SelectionStore, TRASH, folderOf, folderView, groupByDate, inView, newNotePath, shortDate } from '../src/client/library.ts'
import { en, zh } from '../src/client/locales.ts'
import { MINE, type NoteList, type NoteRow } from '../src/shared.ts'
import { excerptOf, summaryOf } from '../src/summary.ts'

const row = (change: Partial<NoteRow>): NoteRow => ({ path: '/n.md', shelf: MINE, folder: '', title: '', snippet: '', updatedAt: 0, pinned: false, ...change })
const label = (key: string): string => key

test('notes are grouped by day, pinned ones first', () => {
  const now = new Date(2026, 11, 23, 0, 30)
  const at = (...date: [number, number, number, number?]): number => new Date(date[0], date[1] - 1, date[2], date[3] ?? 12).getTime()
  const rows = [
    row({ title: 'last year', updatedAt: at(2025, 12, 31) }), row({ title: 'an hour ago', updatedAt: at(2026, 12, 22, 23) }),
    row({ title: 'old but pinned', updatedAt: at(2020, 1, 1), pinned: true }), row({ title: 'now', updatedAt: now.getTime() }),
    row({ title: 'last week', updatedAt: at(2026, 12, 16) }), row({ title: 'this month', updatedAt: at(2026, 12, 1) }), row({ title: 'spring', updatedAt: at(2026, 4, 5) }),
  ]
  assert.deepEqual(groupByDate(rows, now, 'zh', label).map(group => [group.label, group.rows.map(item => item.title)]), [
    ['pinned', ['old but pinned']], ['today', ['now']], ['yesterday', ['an hour ago']], ['week', ['last week']],
    ['month', ['this month']], ['四月', ['spring']], ['2025年12月', ['last year']],
  ])
  // In the trash the date of deletion counts.
  assert.equal(groupByDate([row({ updatedAt: at(2020, 1, 1), deletedAt: now.getTime() })], now, 'zh', label)[0]?.label, 'today')
})

test('a date in the list is as short as it can be', () => {
  const now = new Date(2026, 11, 23, 9, 30)
  const dates = [new Date(2026, 11, 23, 0, 5), new Date(2026, 11, 22, 23), new Date(2026, 11, 17), new Date(2026, 11, 16, 23), new Date(2026, 0, 2), new Date(2025, 11, 31), new Date(2026, 11, 24)]
  assert.deepEqual(dates.map(date => shortDate(date.getTime(), now, 'zh')), ['00:05', '周二', '周四', '12月16日', '1月2日', '2025/12/31', '12月24日'])
})

test('each note is in the views that should show it', () => {
  const work = row({ folder: 'Work' })
  const agents = row({ shelf: '/ws' })
  const views = [MINE, folderView('Work'), folderView('Wor'), AGENTS, '/ws', '/w', TRASH]
  const of = (note: NoteRow): string[] => views.filter(view => inView(note, view))
  assert.deepEqual([of(row({})), of(work), of(agents)], [[MINE], [MINE, folderView('Work')], [AGENTS, '/ws']])
  assert.deepEqual([of({ ...work, deletedAt: 1 }), of({ ...agents, deletedAt: 1 })], [[TRASH], [TRASH]])
  assert.deepEqual([MINE, folderView('A/B'), AGENTS, '/ws', TRASH].map(folderOf), ['', 'A/B', '', '', ''])
})

test('the page remembers where the user left their own notes', () => {
  const storage = (): object => {
    const stored = new Map<string, string>()
    return { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => { stored.set(key, value) } }
  }
  for (const name of ['sessionStorage', 'localStorage']) Object.defineProperty(globalThis, name, { value: storage(), configurable: true })
  const { select, getSnapshot } = new SelectionStore()
  select({ view: folderView('Work'), path: '/a.md' })
  select({ path: '/b.md', step: 'note' })
  assert.equal(getSnapshot().left, undefined)
  select({ view: AGENTS, path: '/ws/c.md' })
  select({ view: TRASH, path: undefined, listHidden: true })
  assert.deepEqual(getSnapshot().left, { view: folderView('Work'), path: '/b.md' })
  // Also after a reload.
  assert.deepEqual(new SelectionStore().getSnapshot(), { view: TRASH, step: 'note', listHidden: true, foldersHidden: false, left: { view: folderView('Work'), path: '/b.md' } })
  // Folded folders stay folded in a new tab, which knows nothing else.
  new SelectionStore().select({ foldersHidden: true })
  Object.defineProperty(globalThis, 'sessionStorage', { value: storage(), configurable: true })
  assert.deepEqual(new SelectionStore().getSnapshot(), { view: MINE, step: 'list', foldersHidden: true })
})

test('a new note is named by its date, inside the folder', () => {
  const now = new Date(2026, 0, 2, 3, 4, 5, 6)
  assert.equal(newNotePath('/lib', '', now), '/lib/20260102-030405006.md')
  assert.equal(newNotePath('/lib', 'A/B', now), '/lib/A/B/20260102-030405006.md')
  assert.equal(newNotePath('C:\\lib', 'A', now), 'C:\\lib\\A\\20260102-030405006.md')
})

test('a row shows text, not Markdown', () => {
  const cases: [string, string, string][] = [
    ['', '', ''],
    ['# Title #1\n\nBody *text* and __more__ `code`.', 'Title #1', 'Body text and more code.'],
    ['---\ntitle: x\n---\n\n> ## Quoted [link](https://a.b)\n', 'Quoted link', ''],
    ['- [ ] milk\n- [x] eggs\n  1. nested', 'milk', 'eggs nested'],
    ['```js\nconst a = 1\n```\n\n---\n\nafter', 'const a = 1', 'after'],
    ['| a | b |\n| - | :-: |\n| 1 | 2 |', 'a b', '1 2'],
    ['snake_case_name and 2 * 3 * 4 = a \\* b', 'snake_case_name and 2 * 3 * 4 = a * b', ''],
    ['# \\*\\*a\\*\\* 这是**重点**，还有\\`代码\\`', '**a** 这是重点，还有`代码`', ''],
    ['见[文档][ref]和脚注[^1]', '见文档和脚注', ''],
    ['# <span style="color:red">重</span>点\n\n<mark>**先看**这里</mark>', '重点', '先看这里'],
    ['<!-- hidden -->\n<https://a.b>\r\n**x', 'https://a.b', '**x'],
  ]
  for (const [text, title, snippet] of cases) assert.deepEqual(summaryOf(text), { title, snippet }, text)
  assert.equal(excerptOf(`# A\n\n${'x'.repeat(50)}Needle`, 'needle'), `…${'x'.repeat(20)}Needle`)
})

test('the list is read again when something changes during a read', async () => {
  const answers: ((list: NoteList) => void)[] = []
  const library = new Library({ list: () => new Promise((resolve) => { answers.push(resolve) }), change: async () => ({}) })
  const answer = (title: string): void => { answers.shift()?.({ library: '/lib', folders: [], workspaces: [], notes: [row({ title })] }) }
  const settle = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve) })
  void library.refresh()
  await settle()
  await library.change({ kind: 'pin', path: '/n.md', pinned: true })
  const again = library.refresh()
  answer('before')
  await settle()
  assert.equal(library.getSnapshot().list?.notes[0]?.title, 'before')
  answer('after')
  await again
  assert.deepEqual([library.getSnapshot().list?.notes[0]?.title, answers.length], ['after', 0])
})

test('both languages say everything, with the same blanks', () => {
  const blanks = (text: string): string => [...text.matchAll(/\{\w+\}/g)].map(match => match[0]).sort().join()
  for (const [key, text] of Object.entries(zh)) assert.equal(blanks(en[key as keyof typeof en]), blanks(text), key)
})

test('a typed address leads to the site it names', () => {
  const cases: [string, string][] = [
    ['example.com', 'https://example.com'], [' docs.example.com:8080/a?b#c ', 'https://docs.example.com:8080/a?b#c'], ['http://a.b', 'http://a.b'],
    ['mailto:a@b.c', 'mailto:a@b.c'], ['README.md', 'README.md'], ['design.md#goals', 'design.md#goals'], ['docs/example.com', 'docs/example.com'], ['#goals', '#goals'], ['../a.b/c', '../a.b/c'],
  ]
  for (const [typed, address] of cases) assert.equal(typedAddress(typed), address)
  assert.deepEqual(['https://a.b', 'HTTP://a.b', 'mailto:a@b.c', 'README.md', '/a', '//a.b', 'javascript:alert(1)', '', undefined].map(canOpen), [true, true, true, false, false, false, false, false, false])
})
