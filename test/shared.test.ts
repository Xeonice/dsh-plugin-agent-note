import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isNoteName, noteNameOf, notePath, reviewId, reviewedNote } from '../src/shared.ts'

test('note names are one safe path segment', () => {
  for (const name of ['plan', 'deploy-plan_v1.2', '发布计划', '2026-12-22', 'a'.repeat(80)]) {
    assert.equal(isNoteName(name), true, name)
  }
  for (const name of ['', '.', '..', '.hidden', '-flag', 'a/b', '../a', 'a\\b', 'a b', 'a\n', 'a\0', 'a:b', 'a'.repeat(81), undefined, 1]) {
    assert.equal(isNoteName(name), false, JSON.stringify(name))
  }
})

test('paths and review ids round-trip to the same note', () => {
  for (const name of ['plan', 'deploy-plan_v1.2', '发布计划']) {
    assert.equal(noteNameOf(notePath(name)), name)
    assert.equal(noteNameOf(`/work/space/${notePath(name)}`), name)
    assert.equal(reviewedNote(reviewId(name)), name)
  }
})

test('other files and other questions are not claimed', () => {
  for (const path of ['README.md', 'notes/plan.md', '.dsh/notes/plan.txt', '.dsh/notes/sub/plan.md', 'x.dsh/notes/plan.md', '.dsh/notes/.hidden.md']) {
    assert.equal(noteNameOf(path), undefined, path)
  }
  for (const id of ['', 'plan', 'agent-note-review:', 'agent-note-review:../a', 'other:agent-note-review:plan']) {
    assert.equal(reviewedNote(id), undefined, id)
  }
})
