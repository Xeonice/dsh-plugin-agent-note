/** What the notes page works out for itself: which list a note is in, in which order, and what a row says. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseNoteAddress } from '../src/client/address.ts'
import { AGENTS, Library, SelectionStore, TRASH, folderOf, folderView, groupByDate, inView, shortDate, viewFor } from '../src/client/library.ts'
import { en, zh } from '../src/client/locales.ts'
import { zh as editor } from '../packages/md-editor/src/client/locales.ts'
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

test('a note is opened where it is, without leaving a list that has it', () => {
  const [mine, filed, agents, deleted] = ['/data/notes/a.md', '/data/notes/Work/b.md', '/w/.dsh/notes/c.md', '/data/notes/.trash/d.md']
  const list = { notes: [row({ path: mine }), row({ path: filed, folder: 'Work' }), row({ path: agents, shelf: '/w' }), row({ path: deleted, deletedAt: 1 })] } as unknown as NoteList
  const from = (view: string, known?: NoteList): string[] => [mine, filed, agents, deleted].map(path => viewFor(path, view, known))
  assert.deepEqual(from(AGENTS, list), [MINE, MINE, AGENTS, TRASH])
  assert.deepEqual(from(folderView('Work'), list), [MINE, folderView('Work'), AGENTS, TRASH])
  assert.deepEqual(from('/w', list), [MINE, MINE, '/w', TRASH])
  assert.deepEqual(from(TRASH, list), [MINE, MINE, AGENTS, TRASH])
  // Before the first answer of the Host, and for notes that are newer than it.
  assert.deepEqual(from(AGENTS), [MINE, MINE, AGENTS, TRASH])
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

test('a note the user came for is looked for until it is found, or another one is opened', () => {
  const { select, getSnapshot } = new SelectionStore()
  select({ view: MINE, path: '/a.md', isAsked: true, step: 'note' })
  select({ side: 'comments' })
  assert.equal(getSnapshot().isAsked, true)
  select({ view: TRASH, path: '/.trash/a.md' })
  assert.equal(getSnapshot().isAsked, undefined)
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
    ...['> ```js\n> x\n> ```', '- ```js\n  x\n  ```', '1. ~~~\n   x\n   ~~~'].map((text): [string, string, string] => [text, 'x', '']),
  ]
  for (const [text, title, snippet] of cases) assert.deepEqual(summaryOf(text), { title, snippet }, text)
  assert.equal(excerptOf(`# A\n\n${'x'.repeat(50)}Needle`, 'needle'), `…${'x'.repeat(20)}Needle`)
})

test('the list is read again when something changes during a read', async () => {
  const answers: ((list: NoteList) => void)[] = []
  const library = new Library({ list: () => new Promise((resolve) => { answers.push(resolve) }), change: async () => ({}) })
  const answer = (title: string): void => { answers.shift()?.({ library: '/lib', libraryLink: '/lib', folders: [], workspaces: [], moved: [], notes: [row({ title })] }) }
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

test('what is said of a note instead of a file is something the editor says', () => {
  const said = Object.keys(zh).filter(key => key in editor)
  assert.deepEqual(said, ['file.missing', 'error.FS_TOO_LARGE', 'error.FS_NOT_TEXT', 'error.conflict', 'save.conflict', 'editor.label', 'editor.hint'])
})

test('both languages say everything, with the same blanks', () => {
  const blanks = (text: string): string => [...text.matchAll(/\{\w+\}/g)].map(match => match[0]).sort().join()
  for (const [key, text] of Object.entries(zh)) assert.equal(blanks(en[key as keyof typeof en]), blanks(text), key)
})

test('a link to a note opens as a note, the agent\'s and the user\'s own', () => {
  const library = '/Users/me/.dsh/data/dsh-plugin-agent-note/notes'
  const linkTo = (path: string): string => `dsh-resource://file/session/s1/${path.split('/').map(encodeURIComponent).join('/')}`
  const at = (path: string, known?: string, libraryLink = library): unknown => {
    const note = parseNoteAddress(linkTo(path), known === undefined ? undefined : { library: known, libraryLink })
    return note && [note.name, note.isMine]
  }
  const list = { library, libraryLink: library }
  assert.deepEqual(parseNoteAddress(linkTo(`${library}/20261224-090000000.md`), list), { sessionId: 's1', path: `${library}/20261224-090000000.md`, name: '20261224-090000000', isMine: true })
  // Right after the page has loaded, nobody knows yet where the library is.
  for (const known of [library, undefined]) {
    assert.deepEqual(at(`${library}/工作/周报 1.md`, known), ['周报 1', true])
    assert.deepEqual(at(`${library}/.trash/工作/a.md`, known), ['a', true])
    assert.deepEqual(at('/w/.dsh/notes/plan.md', known), ['plan', false])
    assert.deepEqual(at('.dsh/notes/plan.md', known), ['plan', false])
    assert.deepEqual(at('/w/.dsh/notes/.trash/plan.md', known), ['plan', false])
    for (const other of ['/w/README.md', `${library}/a.txt`, `${library}/.a.md.json`, `${library}/.hidden.md`, `${library}/.assets/a.md`, `${library}/Work/.trash/a.md`, `${library}/../a.md`, `${library}/.trash/../../a.md`, library, `${library}/.md`, '/w/.dsh/notes/.trash/Old/plan.md']) assert.equal(at(other, known), undefined, other)
  }
  // The user may keep it somewhere else, with a link in its place.
  assert.deepEqual(at('/Volumes/cloud/notes/a.md', '/Volumes/cloud/notes'), ['a', true])
  assert.equal(at('/Volumes/cloud/notes/a.md'), undefined)
  assert.deepEqual(at(`${library}/a.md`, '/Volumes/cloud/notes'), ['a', true])
  // One of another dsh, or a copy of one, is not the user's, and dsh can show it at least.
  const other = '/Volumes/Backup/.dsh/data/dsh-plugin-agent-note/notes/a.md'
  assert.deepEqual([at(other), at(other, library)], [['a', true], undefined])
  assert.equal(at('/w/dsh-plugin-agent-note/notes/a.md', library), undefined)
  assert.equal(parseNoteAddress(`dsh-resource://file/absolute${library}/a.md`, list), undefined)
})
