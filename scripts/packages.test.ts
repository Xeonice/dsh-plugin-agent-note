/** What has to hold between the four plugins, and for the folders in each of them. */
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { basename, dirname, join } from 'node:path/posix'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

/** The folders of the plugins. None takes anything from one behind it. */
const LAYERS = ['packages/md-editor', 'packages/md-comments', 'packages/quick-chat', 'packages/agent-note']

const at = (path: string): string => fileURLToPath(new URL(`../${path}`, import.meta.url))
const read = (path: string): string => readFileSync(at(path), 'utf8')
const plugins = LAYERS.map(path => JSON.parse(read(`${path}/package.json`)))
const [editor, comments, quickChat, notes] = plugins
/**
 * Which others each plugin is put together from. It brings them along and is only there while all of them are; any other
 * one it does without. Notes are what brings all of them together, and each of the others can be installed without notes.
 */
const BUILT_ON = new Map([[editor, []], [comments, [editor]], [quickChat, []], [notes, [editor, quickChat]]])
/** Which ones a plugin brings along besides, for that installing it is enough. It is there without them, so they can be switched off by themselves. */
const ALSO_BRINGS = new Map([[notes, [comments]]])
/** What stands for a plugin in the context while it is there: `mdEditor` for `dsh-plugin-md-editor`. */
const serviceOf = ({ name }: { readonly name: string }): string => name.replace('dsh-plugin-', '').replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase())

/** Every file of this repository, without what is installed, built or git's. */
const filesIn = (folder: string): string[] => readdirSync(at(folder), { withFileTypes: true }).flatMap((entry) => {
  const path = join(folder, entry.name)
  return !entry.isDirectory() ? [path] : ['node_modules', 'lib', '.git'].includes(entry.name) ? [] : filesIn(path)
})
const files = filesIn('.')

/** Tests, and what they stand on. */
const isForTests = (path: string): boolean => path.endsWith('.test.ts') || path.includes('/test-setup/')
const layerOf = (path: string): number => LAYERS.findIndex(layer => path.startsWith(`${layer}/`))
/** Where a file runs: in dsh, in the page, or in both. */
const sideOf = (path: string): string | undefined => /\/src\/(?:shared-with-plugins\/)?(host|client|both)[/.]/.exec(path)?.[1]

/** Files other than by their path: the two halves of each plugin. */
const BY_NAME = new Map<string, string>(plugins.flatMap(({ name }, layer) => [[name, `${LAYERS[layer]}/src/host.ts`], [`${name}/client`, `${LAYERS[layer]}/src/client.ts`]]))

/** What is asked for by `import`, `export … from` and `require`, at the top, within code and in types. Nothing is left of types in what is built. */
function modulesIn(node: ts.Node): { readonly name: string; readonly isType: boolean }[] {
  const asked = ts.isImportDeclaration(node) || ts.isExportDeclaration(node) ? node.moduleSpecifier
    : ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || ts.isIdentifier(node.expression) && node.expression.text === 'require') ? node.arguments[0]
    : ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) ? node.argument.literal : undefined
  const isType = ts.isImportTypeNode(node) || ts.isImportDeclaration(node) && node.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword || ts.isExportDeclaration(node) && node.isTypeOnly
  const names = asked !== undefined && ts.isStringLiteralLike(asked) ? [{ name: asked.text, isType }] : []
  ts.forEachChild(node, (child) => { names.push(...modulesIn(child)) })
  return names
}

/** Which file takes which other one of this repository. */
const imports = files.filter(path => layerOf(path) !== -1 && /\.(tsx?|css)$/.test(path)).flatMap((path) => {
  const names = path.endsWith('.css') ? [...read(path).matchAll(/@import\s+(?:url\(\s*)?["']?([^"')\s;]+)/g)].map(([, name]) => ({ name: name!, isType: false }))
    : modulesIn(ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest))
  return names.flatMap(({ name, isType }) => {
    const target = name.startsWith('.') ? join(dirname(path), name) : BY_NAME.get(name)
    return target === undefined ? [] : [{ path, name, isType, target, says: `${path} imports ${name}` }]
  })
})
/** Those of what is built. */
const built = imports.filter(({ path }) => !isForTests(path))

test('these are all the plugins there are', () => {
  assert.deepEqual(readdirSync(at('packages')).filter(name => existsSync(at(`packages/${name}/package.json`))).map(name => `packages/${name}`).toSorted(), LAYERS.toSorted())
})

test('a file is asked for by the name it has', () => {
  // The build finds one without its ending as well, and nothing here would know what is taken from it.
  assert.deepEqual(imports.filter(({ target }) => !files.includes(target)).map(({ says }) => says), [])
})

test('git has nothing of what is built, and npm nothing of what that is built from', () => {
  for (const name of ['.gitignore', '.npmignore']) for (const layer of LAYERS) assert.equal(existsSync(at(`${layer}/${name}`)) && read(`${layer}/${name}`), read(`${LAYERS[0]}/${name}`), `${layer}/${name}`)
})

test('a plugin comes with the ones it is built on and those it brings besides, as they are here', () => {
  assert.deepEqual([...BUILT_ON.keys()], plugins)
  for (const [plugin, needed] of BUILT_ON) {
    const others = plugins.filter(other => needed.includes(other) || ALSO_BRINGS.get(plugin)?.includes(other))
    assert.equal(plugin.version, editor.version, 'they are released together')
    // pnpm links the one here only for this very version, and takes any other from npm.
    assert.deepEqual(plugin.dependencies ?? {}, Object.fromEntries(others.map(({ name, version }) => [name, version])), plugin.name)
    assert.deepEqual(plugins.filter(({ name }) => name in { ...plugin.optionalDependencies, ...plugin.peerDependencies }).map(({ name }) => name), [], plugin.name)
    // dsh loads each by its name, which is how it finds the title and the icon, and by its id only once.
    const rows = read(`${LAYERS[plugins.indexOf(plugin)]}/cordis.patch.yml`).split('\n').filter(line => !line.startsWith('#') && line !== '')
    assert.deepEqual(rows, ['- insert:', ...[...others, plugin].flatMap(({ name }) => [`    - id: ${name.replace('dsh-plugin-', '')}`, `      name: ${name}`])], plugin.name)
  }
})

test('the page of a plugin takes the ones it is built on from the plugins that have them', () => {
  // Bundled a second time, it would be another editor, with schemas and classes of its own, and a box of which nothing that is drawn in it knows.
  // The page of a plugin does not start when it asks for one that is not there, so all others are not in this.
  for (const [plugin, others] of BUILT_ON) assert.deepEqual(plugin.dsh.client.external ?? [], others.map(({ name }) => `${name}/client`), plugin.name)
})

test('a plugin is there as long as the ones it is built on are, and waits for no other one', () => {
  // Any other is waited for within, by what has to do with it, and all else is there without.
  for (const [layer, plugin] of plugins.entries()) for (const half of ['host', 'client']) {
    const source = read(`${LAYERS[layer]}/src/${half}.ts`)
    const waits = /^export const inject\b/m.test(source) ? /^export const inject = \[([^\]]*)\]/m.exec(source)![1]!.match(/\w+/g) ?? [] : []
    const others = BUILT_ON.get(plugin)!
    assert.deepEqual(waits.filter(name => plugins.some(other => serviceOf(other) === name)), others.map(serviceOf), `${plugin.name}, ${half}`)
    // With only one half of it waiting, notes would have tools and no page.
    for (const other of others) assert.ok(read(`${LAYERS[plugins.indexOf(other)]}/src/${half}.ts`).includes(`ctx.provide('${serviceOf(other)}', `), `${other.name}, ${half}`)
  }
})

test('a plugin that is there without another one takes nothing but types from it by name', () => {
  // dsh hands over what is asked for by name only while that plugin is switched on. The box finds the comments in its context, when they are there.
  // Anything else by name would be bundled, all of that plugin, also when a shared file asks for it.
  const taken = built.filter(({ isType }) => !isType)
  for (const [layer, { name: plugin, dsh }] of plugins.entries()) {
    const external: readonly string[] = dsh.client.external ?? []
    const reached = new Set([`${LAYERS[layer]}/src/client.ts`])
    for (const from of reached) for (const { path, name, target } of taken) if (path === from && !external.includes(name)) reached.add(target)
    assert.deepEqual(taken.filter(({ path, name }) => reached.has(path) && BY_NAME.has(name) && !external.includes(name)).map(({ says }) => `${plugin}: ${says}`), [])
  }
})

test('no plugin takes anything from the ones behind it', () => {
  for (const [taker, giver] of [[3, 2], [3, 1], [2, 1], [1, 0]]) assert.ok(built.some(({ path, target }) => layerOf(path) === taker && layerOf(target) === giver), `${LAYERS[taker!]} takes nothing from ${LAYERS[giver!]}`)
  assert.deepEqual(imports.filter(({ path, target }) => layerOf(target) > layerOf(path)).map(({ says }) => says), [])
})

test('a plugin takes from another one only what that shares', () => {
  // A test may look further, at what the other plugin really does.
  const isShared = (path: string): boolean => path.includes('/src/shared-with-plugins/')
  assert.deepEqual(built.filter(({ path, name, target }) => layerOf(path) !== layerOf(target) && !isShared(target) && !BY_NAME.has(name)).map(({ says }) => says), [])
  // Whatever a shared file takes is bundled by others too, so it has to be seen from its place that it is.
  assert.deepEqual(built.filter(({ path, name, target }) => isShared(path) && !isShared(target) && !BY_NAME.has(name)).map(({ says }) => says), [])
})

test('what runs in dsh and what runs in the page do not take from each other', () => {
  assert.deepEqual(files.filter(path => /\/src\/.*\.tsx?$/.test(path) && !isForTests(path) && sideOf(path) === undefined), [], 'its place says where a file runs')
  assert.deepEqual(built.filter(({ path, target }) => sideOf(target) !== sideOf(path) && sideOf(target) !== 'both').map(({ says }) => says), [])
})

test('the looks a plugin takes over from another one are there', () => {
  // By the names of its classes and variables, which nothing else would miss when they change.
  const looks = files.filter(path => /\/src\/.*\.(tsx?|css)$/.test(path) && !isForTests(path))
  for (const [layer, prefix] of [[0, 'md-editor'], [2, 'quick-chat']] as const) {
    const namesIn = (path: string): string[] => read(path).match(new RegExp(`(?<![\\w-])(?:--)?${prefix}-[a-z][\\w-]*`, 'g')) ?? []
    const known = new Set(looks.filter(path => layerOf(path) === layer).flatMap(namesIn))
    assert.deepEqual(looks.filter(path => layerOf(path) !== layer).flatMap(path => namesIn(path).filter(name => !known.has(name)).map(name => `${path} uses ${name}`)), [])
  }
  // The box is there without the others. It may look for what is theirs, and say how that looks within the box, but has no looks from them for itself.
  const own = looks.filter(path => layerOf(path) === 2)
  assert.deepEqual(own.flatMap(path => (read(path).match(path.endsWith('.tsx') ? /(?<!['/])\bmd-(?:editor|comments)-[\w-]*/g : /var\(--md-[\w-]*/g) ?? []).map(name => `${path} uses ${name}`)), [])
})

test('a test is where it is run, beside what it is about', () => {
  const tests = files.filter(path => /\.test\.\w+$/.test(path))
  assert.deepEqual(tests.filter(path => !/^(scripts\/[^/]+|packages\/[^/]+\/src\/.+)\.test\.ts$/.test(path)), [], 'package.json runs only those in these places')
  // `x.test.ts` is about `x`, and so is `x.something.test.ts`.
  const hasSource = (path: string): boolean => ['ts', 'tsx'].some(type => existsSync(at(join(dirname(path), `${basename(path).split('.')[0]}.${type}`))))
  assert.deepEqual(tests.filter(path => path.startsWith('packages/') && !hasSource(path)), [])
})

/** The box to write to an agent in, and what brings its messages there. They are over the whole window, over a note, and can be over anything. */
const BOX = 'packages/quick-chat/src/client/chat-box/'
const SENDING = 'packages/quick-chat/src/client/sending/'
const SHARED = 'packages/quick-chat/src/shared-with-plugins/client/'
const COMMENTS = 'packages/md-comments/src/shared-with-plugins/'
/** The names under which the browser keeps what was begun, which tell where the box is from. */
const KEPT = 'packages/quick-chat/src/client/browser-keys.ts'
/** What they take from elsewhere. There is nothing about files, comments or passages in it. */
const NEUTRAL = [
  ...files.filter(path => path.startsWith(SHARED) && !isForTests(path)),
  `${COMMENTS}client/store.ts`, `${COMMENTS}client/stored.ts`, `${COMMENTS}client/inbox.ts`, `${COMMENTS}both/lines.ts`,
]
const isBox = (path: string): boolean => path.startsWith(BOX) || path.startsWith(SENDING)

test('the box takes nothing from what it is over, and sending nothing from the box', () => {
  assert.ok(built.some(({ path, target }) => path.startsWith(BOX) && target.startsWith(SENDING)))
  assert.deepEqual(built.filter(({ path, target }) => isBox(path) && !NEUTRAL.includes(target) && target !== KEPT && !target.startsWith(SENDING) && !(path.startsWith(BOX) && target.startsWith(BOX))).map(({ says }) => says), [])
  // Those are neutral only as long as they take nothing else.
  assert.deepEqual(built.filter(({ path, target }) => NEUTRAL.includes(path) && !NEUTRAL.includes(target)).map(({ says }) => says), [])
})

test('there is one way for a message to get to a conversation', () => {
  const callers = (call: RegExp): string[] => files.filter(path => /^packages\/(?:quick-chat|agent-note)\/src\/client\//.test(path) && !isForTests(path) && call.test(read(path)))
  assert.deepEqual(callers(/\.prompt\(/), [`${SENDING}conversations.ts`])
  assert.deepEqual(callers(/\btalk\??\.send\(/), [`${SENDING}deliver.ts`])
  // Only a command goes the way dsh has for it, from its own field.
  assert.deepEqual(callers(/\.submit\(/), [`${SENDING}dsh-input.ts`])
})

test('the box does not say what it is over', () => {
  const own = /'(?:\.\.\/)+md-comments\/[^']+'/g
  /** Within names as well, as in `noteTitle` and `lastComment`, and in what people read. */
  const other = /(?<![a-z])(?:notes?|comments?|passages?|threads?|library)(?![a-z])|(?:Notes?|Comments?|Passages?|Threads?|Library)(?![a-z])|笔记|批注|选段|\[data-side|\.dsh\b|\bmd-(?:editor|comments)|tiptap|prosemirror/g
  const found = files.filter(path => (isBox(path) || NEUTRAL.includes(path)) && !isForTests(path)).flatMap(path => read(path).split('\n').flatMap((line, at) => [...line.replace(own, '').matchAll(other)].map(([word]) => `${path}:${at + 1} says ${word}`)))
  assert.deepEqual(found, [])
})

test('the box has looks for all of itself, and for nothing else', () => {
  const classesIn = (text: string, pattern: RegExp): string[] => [...new Set([...text.matchAll(pattern)].flatMap(([, names]) => names!.split(' ')))].toSorted()
  const drawn = files.filter(path => path.startsWith(BOX) && path.endsWith('.tsx')).map(read).join('\n')
  const selected = /\.([a-z][\w-]*)(?![^{]*;)/g
  // Names of dsh's slots have a dot in them as well.
  const own = classesIn(read(`${BOX}chat.css`).replaceAll(/'[^'\n]*'/g, ''), selected)
  assert.deepEqual(own, classesIn(drawn, /[cC]lassName="([^"]+)"/g))
  // What is around it does not reach into it, except for what a conversation shows of comments, which has to go with the colour of the bubbles there.
  const shown = '.quick-chat-talk [data-message-bubble] '
  const others = files.filter(path => layerOf(path) !== -1 && path.endsWith('.css') && !path.startsWith(BOX))
  assert.deepEqual(others.flatMap(path => classesIn(read(path).split('\n').filter(line => !line.startsWith(shown)).join('\n'), selected).filter(name => own.includes(name)).map(name => `${path} has looks for ${name}`)), [])
})
