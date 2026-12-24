import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isNoteName, isTrashPath, newNotePath, noteNameOf, notePath } from '../src/shared.ts'

test('note names are one safe path segment', () => {
  for (const name of ['plan', 'deploy-plan_v1.2', '发布计划', '2026-12-22', 'a'.repeat(80)]) {
    assert.equal(isNoteName(name), true, name)
  }
  for (const name of ['', '.', '..', '.hidden', '-flag', 'a/b', '../a', 'a\\b', 'a b', 'a\n', 'a\0', 'a:b', 'a'.repeat(81), undefined, 1]) {
    assert.equal(isNoteName(name), false, JSON.stringify(name))
  }
})

test('a path leads to the note it was made for', () => {
  for (const name of ['plan', 'deploy-plan_v1.2', '发布计划']) {
    assert.equal(noteNameOf(notePath(name)), name)
    assert.equal(noteNameOf(`/work/space/${notePath(name)}`), name)
  }
})

test('other files are not claimed', () => {
  for (const path of ['README.md', 'notes/plan.md', '.dsh/notes/plan.txt', '.dsh/notes/sub/plan.md', 'x.dsh/notes/plan.md', '.dsh/notes/.hidden.md']) {
    assert.equal(noteNameOf(path), undefined, path)
  }
  for (const path of ['.dsh/notes/.trash/plan.md', '/work/.dsh/notes/.trash']) assert.equal(isTrashPath(path), true, path)
  for (const path of ['.dsh/notes/plan.md', '.trash/plan.md', 'x.dsh/notes/.trash/plan.md', '.dsh/notes/.trashed.md']) assert.equal(isTrashPath(path), false, path)
})

test('a new note is named by its date, inside the folder', () => {
  const now = new Date(2026, 0, 2, 3, 4, 5, 6)
  assert.equal(newNotePath('/lib', '', now), '/lib/20260102-030405006.md')
  assert.equal(newNotePath('/lib', 'A/B', now), '/lib/A/B/20260102-030405006.md')
  assert.equal(newNotePath('C:\\lib', 'A', now), 'C:\\lib\\A\\20260102-030405006.md')
})
