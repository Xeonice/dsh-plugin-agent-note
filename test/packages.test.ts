import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const [notes, editor] = ['package.json', 'packages/md-editor/package.json'].map(path => JSON.parse(read(path)))

test('the notes depend on the editor of this repository', () => {
  assert.equal(notes.version, editor.version)
  // pnpm links the one here only for this very version, and takes any other from npm.
  assert.equal(notes.dependencies?.[editor.name], editor.version)
})

test('both plugins load the editor by its name, which is how dsh finds its title and icon', () => {
  const row = `- id: md-editor\n      name: ${editor.name}\n`
  assert.ok(read('cordis.patch.yml').includes(row))
  assert.ok(read('packages/md-editor/cordis.patch.yml').includes(row))
})
