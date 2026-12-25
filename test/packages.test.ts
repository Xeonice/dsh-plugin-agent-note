import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path/posix'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const [notes, editor, comments] = ['package.json', 'packages/md-editor/package.json', 'packages/md-comments/package.json'].map(path => JSON.parse(read(path)))

test('the notes and the comments depend on the editor of this repository', () => {
  for (const plugin of [notes, comments]) {
    assert.equal(plugin.version, editor.version)
    // pnpm links the one here only for this very version, and takes any other from npm.
    assert.equal(plugin.dependencies?.[editor.name], editor.version)
  }
})

test('all plugins load the editor by its name, which is how dsh finds its title and icon', () => {
  const row = `- id: md-editor\n      name: ${editor.name}\n`
  for (const dir of ['', 'packages/md-editor/', 'packages/md-comments/']) assert.ok(read(`${dir}cordis.patch.yml`).includes(row), dir)
})

test('the page of a plugin takes the editor from the plugin that has it', () => {
  // Bundled a second time, it would be another editor, with schemas and classes of its own.
  for (const plugin of [notes, comments]) assert.ok(plugin.dsh.client.external.includes(`${editor.name}/client`), plugin.name)
})

test('no layer knows of the ones that are built on it', () => {
  /** From the lowest up. */
  const layers = ['packages/md-editor/src', 'packages/md-comments/src', 'src']
  const packages = [editor.name, comments.name, notes.name]
  const imports = layers.flatMap((layer, at) => readdirSync(fileURLToPath(new URL(`../${layer}`, import.meta.url)), { recursive: true, encoding: 'utf8' })
    .filter(file => /\.tsx?$/.test(file))
    .flatMap((file) => {
      const path = join(layer, file.replaceAll('\\', '/'))
      return [...read(path).matchAll(/(?:from|import) *\(?'([^']+)'/g)].map(([, to]) => ({
        path, to: to!, at,
        // By a path within the repository, or by the name of a package.
        reaches: to!.startsWith('.') ? layers.findIndex(item => join(dirname(path), to!).startsWith(`${item}/`)) : packages.findIndex(name => to === name || to!.startsWith(`${name}/`)),
      }))
    }))
  assert.ok(imports.some(({ at, reaches }) => at === 2 && reaches === 1), 'the notes take the comments from their package')
  assert.deepEqual(imports.filter(({ at, reaches }) => reaches > at).map(({ path, to }) => `${path} imports ${to}`), [])
})
