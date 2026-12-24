/** What the message box makes of the names of files in an answer. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { plainWith } from '../src/client/titles.ts'
import { MINE, newNotePath, type NoteList, type NoteRow } from '../src/shared.ts'

const row = (path: string, title: string, shelf = MINE): NoteRow => ({ path, shelf, folder: '', title, snippet: '', updatedAt: 0, pinned: false })
const listOf = (library: string, ...notes: NoteRow[]): NoteList => ({ library, libraryLink: library, folders: [], workspaces: [], notes, moved: [] })
const say = (title: string): string => title === '' ? '未命名的笔记' : `《${title}》`

const library = '/Users/a b/.dsh/data/dsh-plugin-agent-note/notes'
const file = '20261224-090000000.md'
const other = '20261224-100000000.md'
const list = listOf(
  library, row(`${library}/${file}`, '周会纪要 *v2* [草稿]'), row(`${library}/工作 计划/${other}`, '发布计划'), row(`${library}/20261224-110000000.md`, ''),
  row('/work/.dsh/notes/plan.md', '上线步骤', '/work'),
)
const read = plainWith(list, say)
const TITLE = '《周会纪要 *v2* [草稿]》'

test('a link that has the name of the file for its text is shown with the title', () => {
  const address = `${library.replace(' ', '%20')}/${file}`
  const links = [
    `[${file}](file://${address})`, `[\`${file}\`](${address})`, `[**${file}**](<${library}/${file}>)`, `**[${file}](${address})**`, `[${file.slice(0, -3)}](file://${address}#L12)`,
    `[${library}/${file}](${address}:12)`, `[${file}](${file})`, `[${file}](~/.dsh/data/dsh-plugin-agent-note/notes/${file})`,
    `[${file}](${address}:12-20)`,
  ]
  for (const link of links) assert.equal(read(`${link} 是一篇\n\n- 纪要`), `${TITLE} 是一篇 纪要`, link)
  assert.equal(read('见 [plan.md](file:///work/.dsh/notes/plan.md)'), '见 《上线步骤》')
  assert.equal(read(`见《[${file}](${address})》`), '见《周会纪要 *v2* [草稿]》', 'it is in its marks already')
})

test('what a link says for itself, and other files, stay as they are', () => {
  for (const [markdown, text] of [
    [`[第二步](file://${library}/${file})`, '第二步'], ['[plan.md](/project/plan.md) 和 plan.md', 'plan.md 和 plan.md'], ['[](/work/.dsh/notes/plan.md)x', 'x'],
    ['[20261225-000000000.md](/x/20261225-000000000.md)', '20261225-000000000.md'], ['编号 20261224-090000000', '编号 20261224-090000000'],
    ['120261224-090000000.md 20261224-090000000.mdx', '120261224-090000000.md 20261224-090000000.mdx'],
  ] as const) assert.equal(read(markdown), text, markdown)
  assert.equal(plainWith(undefined, say)(`**${file}**\n\nx`), `${file} x`)
})

test('the name of a file as notes of the user have it is shown as the title anywhere, without its path', () => {
  const home = library.replace('/Users/a b', '~')
  for (const name of [file, `\`${file}\``, `${library}/${file}`, `${home}/${file}`, `notes/${file}`, `@${library}/${file}`, `file://${library}/${file}`, `file://${library.replace(' ', '%20')}/${file}`, `$HOME/.dsh/data/dsh-plugin-agent-note/notes/${file}`, `…/notes/${file}`, `<file://${library}/${file}>`]) {
    assert.equal(read(`看了 ${name}，还行`), `看了 ${TITLE}，还行`, name)
    assert.equal(read(`看了${name}`), `看了${TITLE}`, name)
  }
  assert.equal(read(`${file} 和 ${library}/工作 计划/${other}，还有20261224-110000000.md`), `${TITLE} 和 工作 计划/《发布计划》，还有未命名的笔记`, 'the page shows the folder as well')
  assert.equal(read(`[还没写完](file://${library}/${file}`), `[还没写完](${TITLE}`, 'more of it is to come')
  // One that was made just now has the same kind of name.
  const made = newNotePath(library, '', new Date())
  assert.equal(plainWith(listOf(library, row(made, 'New')), say)(made), '《New》')
})

test('a copy of a note, or another file with its name in it, stays as it is', () => {
  for (const text of [
    `已复制到 docs/${file}，原笔记没动`, `~/Desktop/${file}`, `/Users/a b/Desktop/${file}`, `~/notes/${file}`, `/other/notes/${file}`, `./${file}`, `备份/${file}`, `mynotes/${file}`,
    `${file}.bak`, `backup-${file}`, `file:///Users/a%20b/${file}`, `x@notes/${file}`,
  ]) assert.equal(read(`\`${text}\` 和 ${text}`), `${text} 和 ${text}`)
  // Their folders have the name of the library, or of a folder in it, at the end.
  for (const text of [`~/Documents/Meeting notes/${file}`, `/Users/a b/My notes/${file}`, `D:\\My notes\\${file}`, `~/桌面/我的notes/${file}`, `~/Desktop/旧 工作 计划/${other}`, `docs/a 工作 计划/${other}`]) {
    assert.equal(read(`Copied to \`${text}\``), `Copied to ${text}`)
    assert.equal(read(`已把 ${file} 复制到 ${text}`), `已把 ${TITLE} 复制到 ${text}`)
  }
  assert.equal(read(`\`cp notes/${file} My notes/${file}\``), `cp notes/${file} My notes/${file}`)
  assert.equal(read(`[${file}](docs/${file}) <file:///docs/${file}>`), file)
  for (const link of [`[备份 ${file}](docs/${file})`, `[${file}:12](docs/${file}:12)`, `[${file}](docs/${file}:12-20)`, `[${file}](/Users/a b/C# demo/${file})`]) assert.equal(read(link), /\[(.*?)\]/.exec(link)![1], link)
})

test('an answer tells of the places a note has been in', () => {
  const now = `${library}/归档/${file}`
  const before = [`${library}/${file}`, `${library}/.trash/${file}`, '/work/.dsh/notes/plan.md']
  const moved = plainWith({ ...listOf(library, row(now, 'One'), row(`${library}/新 名/${other}`, 'Two')), moved: [...before.map(from => ({ from, to: now })), { from: `${library}/旧 名`, to: `${library}/新 名` }] }, say)
  assert.equal(moved(`已更新 \`${library}/${file}\`，补上了结论`), '已更新 《One》，补上了结论')
  assert.equal(moved(`从 \`${library}/${file}\` 移到 \`${now}\``), '从 《One》 移到 归档/《One》')
  assert.equal(moved(`file://${library}/${file}、file://${encodeURI(`${library}/新 名`)}/${other}`), '《One》、新 名/《Two》')
  assert.equal(moved(`从 旧 名/${other} 移到 新 名/${other}`), '从 旧 名/《Two》 移到 新 名/《Two》')
  assert.equal(moved(`[${file}](${library}/.trash/${file}) ${library}/别处/${file}`), `《One》 ${library}/别处/${file}`)
})

test('the title is not said twice when an answer has both', () => {
  const written = TITLE.replace(/[*[\]]/g, '\\$&')
  for (const text of [`${written}（${file}）`, `**${written}** (\`${library}/${file}\`)`, `${written}（[${file}](${library}/${file})）`, `${file}（${written}）`]) assert.equal(read(`更新了 ${text}。`), `更新了 ${TITLE}。`, text)
  for (const said of ['《发布计划》', '**发布计划**', '“发布计划”', `[发布计划](${library}/工作 计划/${other})`]) {
    for (const name of [other, `\`${library}/工作 计划/${other}\``, `工作 计划/${other}`]) assert.equal(read(`更新了${said}（${name}）`), `更新了${said.replace(/\*|\[|\].*/g, '')}`, `${said} ${name}`)
  }
  for (const quoted of [`《\`${other}\`》`, `《**${other}**》`, `《${library}/${other.replace(other, file)}》`]) assert.equal(read(`见${quoted}`), quoted.includes(file) ? `见${TITLE}` : '见《发布计划》', quoted)
  assert.equal(read(`见《工作 计划/${other}》`), '见《工作 计划/发布计划》')
  assert.equal(read(`${file}/${other} 和 \`${file}\`/\`${other}\``), `${TITLE}/《发布计划》 和 ${TITLE}/《发布计划》`)
  const quoted = plainWith(list, title => `"${title}"`)
  assert.equal(quoted(`Compared ${other}/${other}, "${other}"`), 'Compared "发布计划"/"发布计划", "发布计划"')
})

test('nothing is made up for a name that two notes have', () => {
  const twice = plainWith(listOf('/lib', row(`/lib/A/${file}`, 'One'), row(`/lib/B/${file}`, 'Two')), say)
  assert.equal(twice(`${file}, [${file}](/lib/B/${file})`), `${file}, 《Two》`)
})

test('a note is known by where it was before, by a link to the library, and by a path of Windows', () => {
  const moved: NoteList = { ...listOf('/lib', row(`/lib/B/${file}`, 'One')), libraryLink: '/home/notes', moved: [{ from: `/lib/${file}`, to: `/lib/B/${file}` }] }
  assert.equal(plainWith(moved, say)(`[${file}](/home/notes/${file}) /home/notes/B/${file}`), '《One》 B/《One》')
  const windows = plainWith(listOf('C:\\Users\\a b\\notes', row(`C:\\Users\\a b\\notes\\${file}`, 'One')), say)
  assert.equal(windows(`[${file}](file:///C:/Users/a%20b/notes/${file}), \`C:\\Users\\a b\\notes\\${file}\`, C:/Users/a b/notes/${file}`), '《One》, 《One》, 《One》')
  // The directory dsh has it in, with a sign behind the backslash that Markdown could take for an escaped one.
  const home = 'C:\\Users\\Li\\.dsh\\data\\dsh-plugin-agent-note\\notes'
  const usual = plainWith(listOf(home, row(`${home}\\${file}`, 'One'), row(`${home}\\工作\\${other}`, 'Two')), say)
  assert.equal(usual(`\`${home}\\${file}\` ${home}\\${file} file:///${home.replaceAll('\\', '/')}/${file} \`${home}\\工作\\${other}\``), '《One》 《One》 《One》 工作/《Two》')
})
