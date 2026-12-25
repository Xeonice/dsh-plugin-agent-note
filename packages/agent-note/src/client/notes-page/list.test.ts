/** Which list a note is in and in which order, and what the page remembers of that. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MINE, type NoteList, type NoteRow } from '../../both/contract.ts'
import { AGENTS, SelectionStore, TRASH, folderOf, folderView, groupByDate, inView, shortDate, viewFor } from './list.ts'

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
