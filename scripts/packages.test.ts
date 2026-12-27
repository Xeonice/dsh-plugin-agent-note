/** What has to hold between the three plugins, and for the folders in each of them. */
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { basename, dirname, join } from 'node:path/posix'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

/** The folders of the plugins, each built on the ones before it. */
const LAYERS = ['packages/md-editor', 'packages/md-comments', 'packages/agent-note']
/** The box is in a folder beside them, and built into the notes. */
const BUILT_IN = 'packages/quick-chat'

const at = (path: string): string => fileURLToPath(new URL(`../${path}`, import.meta.url))
const read = (path: string): string => readFileSync(at(path), 'utf8')
const [editor, comments, notes] = LAYERS.map(path => JSON.parse(read(`${path}/package.json`)))

/** Every file of this repository, without what is installed, built or git's. */
const filesIn = (folder: string): string[] => readdirSync(at(folder), { withFileTypes: true }).flatMap((entry) => {
  const path = join(folder, entry.name)
  return !entry.isDirectory() ? [path] : ['node_modules', 'lib', '.git'].includes(entry.name) ? [] : filesIn(path)
})
const files = filesIn('.')

/** Tests, and what they stand on. */
const isForTests = (path: string): boolean => path.endsWith('.test.ts') || path.includes('/test-setup/')
const layerOf = (path: string): number => path.startsWith(`${BUILT_IN}/`) ? 2 : LAYERS.findIndex(layer => path.startsWith(`${layer}/`))
/** Where a file runs: in dsh, in the page, or in both. */
const sideOf = (path: string): string | undefined => /\/src\/(?:shared-with-plugins\/)?(host|client|both)[/.]/.exec(path)?.[1]

/** The page's half of the editor, which plugins ask dsh for by this name instead of bundling it. */
const EDITOR = `${editor.name}/client`
/** Files other than by their path. */
const BY_NAME = new Map([editor, comments, notes].flatMap(({ name }, layer) => [[name, `${LAYERS[layer]}/src/host.ts`], [`${name}/client`, `${LAYERS[layer]}/src/client.ts`]]))

/** What is asked for by `import` and `export … from`, at the top, within code and in types. */
function modulesIn(node: ts.Node): string[] {
  const asked = ts.isImportDeclaration(node) || ts.isExportDeclaration(node) ? node.moduleSpecifier
    : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword ? node.arguments[0]
    : ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) ? node.argument.literal : undefined
  const names = asked !== undefined && ts.isStringLiteralLike(asked) ? [asked.text] : []
  ts.forEachChild(node, (child) => { names.push(...modulesIn(child)) })
  return names
}

/** Which file takes which other one of this repository. */
const imports = files.filter(path => layerOf(path) !== -1 && /\.(tsx?|css)$/.test(path)).flatMap((path) => {
  const names = path.endsWith('.css') ? [...read(path).matchAll(/@import\s+(?:url\(\s*)?["']?([^"')\s;]+)/g)].map(([, name]) => name!)
    : modulesIn(ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest))
  return names.flatMap((name) => {
    const target = name.startsWith('.') ? join(dirname(path), name) : BY_NAME.get(name)
    return target === undefined ? [] : [{ path, name, target, says: `${path} imports ${name}` }]
  })
})
/** Those of what is built. */
const built = imports.filter(({ path }) => !isForTests(path))

test('these are all the plugins there are', () => {
  assert.deepEqual(readdirSync(at('packages')).filter(name => existsSync(at(`packages/${name}/package.json`))).map(name => `packages/${name}`).toSorted(), [...LAYERS, BUILT_IN].toSorted())
})

test('the notes and the comments depend on the editor of this repository', () => {
  for (const plugin of [notes, comments]) {
    assert.equal(plugin.version, editor.version)
    // pnpm links the one here only for this very version, and takes any other from npm.
    assert.equal(plugin.dependencies?.[editor.name], editor.version)
  }
})

test('all plugins load the editor by its name, which is how dsh finds its title and icon', () => {
  const row = `- id: md-editor\n      name: ${editor.name}\n`
  for (const layer of LAYERS) assert.ok(read(`${layer}/cordis.patch.yml`).includes(row), layer)
})

test('the page of a plugin takes the editor from the plugin that has it', () => {
  // Bundled a second time, it would be another editor, with schemas and classes of its own.
  for (const plugin of [notes, comments]) assert.ok(plugin.dsh.client.external.includes(EDITOR), plugin.name)
})

test('no layer takes anything from the ones that are built on it', () => {
  assert.ok(built.some(({ path, target }) => layerOf(path) === 2 && layerOf(target) === 1), 'the notes take the comments from their package')
  assert.deepEqual(imports.filter(({ path, target }) => layerOf(target) > layerOf(path)).map(({ says }) => says), [])
})

test('a plugin takes from another one only what that shares', () => {
  // A test may look further, at what the other plugin really does.
  const isShared = (path: string): boolean => path.includes('/src/shared-with-plugins/')
  assert.deepEqual(built.filter(({ path, name, target }) => layerOf(path) !== layerOf(target) && !isShared(target) && name !== EDITOR).map(({ says }) => says), [])
  // Whatever a shared file takes is bundled by others too, so it has to be seen from its place that it is.
  // The box has only the notes that bundle it, and its shared files still take types from the rest of it.
  assert.deepEqual(built.filter(({ path, name, target }) => isShared(path) && !isShared(target) && name !== EDITOR && !path.startsWith(`${BUILT_IN}/`)).map(({ says }) => says), [])
})

test('what runs in dsh and what runs in the page do not take from each other', () => {
  assert.deepEqual(files.filter(path => /\/src\/.*\.tsx?$/.test(path) && !isForTests(path) && sideOf(path) === undefined), [], 'its place says where a file runs')
  assert.deepEqual(built.filter(({ path, target }) => sideOf(target) !== sideOf(path) && sideOf(target) !== 'both').map(({ says }) => says), [])
})

test('the looks a plugin takes over from the editor are there', () => {
  // By the names of its classes and variables, which nothing else would miss when they change.
  const namesIn = (path: string): string[] => read(path).match(/(?<![\w-])(?:--)?md-editor-[a-z][\w-]*/g) ?? []
  const looks = files.filter(path => /\/src\/.*\.(tsx?|css)$/.test(path) && !isForTests(path))
  const known = new Set(looks.filter(path => layerOf(path) === 0).flatMap(namesIn))
  assert.deepEqual(looks.filter(path => layerOf(path) > 0).flatMap(path => namesIn(path).filter(name => !known.has(name)).map(name => `${path} uses ${name}`)), [])
})

test('a test is where it is run, beside what it is about', () => {
  const tests = files.filter(path => /\.test\.\w+$/.test(path))
  assert.deepEqual(tests.filter(path => !/^(scripts\/[^/]+|packages\/[^/]+\/src\/.+)\.test\.ts$/.test(path)), [], 'package.json runs only those in these places')
  // `x.test.ts` is about `x`, and so is `x.something.test.ts`.
  const hasSource = (path: string): boolean => ['ts', 'tsx'].some(type => existsSync(at(join(dirname(path), `${basename(path).split('.')[0]}.${type}`))))
  assert.deepEqual(tests.filter(path => path.startsWith('packages/') && !hasSource(path)), [])
})

/** The box to write to an agent in, and what brings its messages there. They are over a note today, and can be over anything. */
const BOX = `${BUILT_IN}/src/client/chat-box/`
const SENDING = `${BUILT_IN}/src/client/sending/`
const SHARED = `${BUILT_IN}/src/shared-with-plugins/client/`
const COMMENTS = 'packages/md-comments/src/shared-with-plugins/'
/** What they take from elsewhere here. There is nothing about files, comments or passages in it. */
const NEUTRAL = [
  ...files.filter(path => path.startsWith(SHARED) && !isForTests(path)),
  `${COMMENTS}client/store.ts`, `${COMMENTS}client/stored.ts`, `${COMMENTS}client/inbox.ts`, `${COMMENTS}both/lines.ts`,
]
const isBox = (path: string): boolean => path.startsWith(BOX) || path.startsWith(SENDING)

test('the box takes nothing from what it is over, and sending nothing from the box', () => {
  assert.ok(built.some(({ path, target }) => path.startsWith(BOX) && target.startsWith(SENDING)))
  assert.deepEqual(built.filter(({ path, target }) => isBox(path) && !NEUTRAL.includes(target) && !target.startsWith(SENDING) && !(path.startsWith(BOX) && target.startsWith(BOX))).map(({ says }) => says), [])
  // Those are neutral only as long as they take nothing else, but for what a message is.
  assert.deepEqual(built.filter(({ path, target }) => NEUTRAL.includes(path) && !NEUTRAL.includes(target) && !(path.startsWith(SHARED) && target.startsWith(SENDING))).map(({ says }) => says), [])
})

test('there is one way for a message to get to a conversation', () => {
  const callers = (call: RegExp): string[] => files.filter(path => layerOf(path) === 2 && sideOf(path) === 'client' && !isForTests(path) && call.test(read(path)))
  assert.deepEqual(callers(/\.prompt\(/), [`${SENDING}conversations.ts`])
  assert.deepEqual(callers(/\btalk\??\.send\(/), [`${SENDING}deliver.ts`])
})

test('the box does not say what it is over', () => {
  /** `agent-note` is only the name of the plugin, in classes, in slots and in what the browser keeps. Except for these three, which are of the page of a note. */
  const own = /agent-notes?(?!-(?:view|text|top)\b)(?:[-.][\w.-]+)?|agentNote|'(?:\.\.\/)+md-comments\/[^']+'/g
  /** Within names as well, as in `noteTitle` and `lastComment`, and in what people read. */
  const other = /(?<![a-z])(?:notes?|comments?|passages?|threads?|library)(?![a-z])|(?:Notes?|Comments?|Passages?|Threads?|Library)(?![a-z])|笔记|批注|选段|\[data-side|\.dsh\b|\bmd-(?:editor|comments)|tiptap|prosemirror/g
  const found = files.filter(path => (isBox(path) || NEUTRAL.includes(path)) && !isForTests(path)).flatMap(path => read(path).split('\n').flatMap((line, at) => [...line.replace(own, '').matchAll(other)].map(([word]) => `${path}:${at + 1} says ${word}`)))
  assert.deepEqual(found, [])
})

test('the box has looks for all of itself, and for nothing else', () => {
  const classesIn = (text: string, pattern: RegExp): string[] => [...new Set([...text.matchAll(pattern)].flatMap(([, names]) => names!.split(' ')))].toSorted()
  const drawn = files.filter(path => path.startsWith(BOX) && path.endsWith('.tsx')).map(read).join('\n')
  const selected = /\.([a-z][\w-]*)(?![^{]*;)/g
  const own = classesIn(read(`${BOX}chat.css`), selected)
  assert.deepEqual(own, classesIn(drawn, /[cC]lassName="([^"]+)"/g))
  // What is around it does not reach into it, except for what a conversation shows of notes, which has to go with the colour of the bubbles there.
  const shown = '.agent-note-talk [data-message-bubble] '
  const others = files.filter(path => layerOf(path) === 2 && path.endsWith('.css') && !path.startsWith(BOX))
  assert.deepEqual(others.flatMap(path => classesIn(read(path).split('\n').filter(line => !line.startsWith(shown)).join('\n'), selected).filter(name => own.includes(name)).map(name => `${path} has looks for ${name}`)), [])
})
