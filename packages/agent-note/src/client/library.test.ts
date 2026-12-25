/** What the page knows of the notes stays up to date. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MINE, type NoteList } from '../both/contract.ts'
import { Library, rootOf } from './library.ts'

test('the list is read again when something changes during a read', async () => {
  const answers: ((list: NoteList) => void)[] = []
  const library = new Library({ list: () => new Promise((resolve) => { answers.push(resolve) }), change: async () => ({}) })
  const answer = (title: string): void => { answers.shift()?.({ library: '/lib', libraryLink: '/lib', folders: [], workspaces: [], moved: [], notes: [{ path: '/n.md', shelf: MINE, folder: '', title, snippet: '', updatedAt: 0, pinned: false }] }) }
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

test('the workspace of an agent\'s note is in its path', () => {
  assert.equal(rootOf('/a/b/.dsh/notes/plan.md'), '/a/b')
  assert.equal(rootOf('C:\\a\\.dsh\\notes\\plan.md'), 'C:\\a')
  assert.equal(rootOf('/home/me/notes/plan.md'), undefined)
})
