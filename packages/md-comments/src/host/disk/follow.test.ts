/** Whether comments are found again after somebody did something to their file, on real files and with real commands. */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import LocalFileSystem from '@deepseek-ai/dsh-fs-local'
import { numberOf } from './memory.ts'
import { recordOf } from './record.ts'
import { OTHER, PLAN, QUOTE, texts, world } from '../../../test-setup/world.ts'

const SAID = 'Is that right?'

/** Where the comment on `docs/plan.md` is when somebody looks at a file. */
type Found =
  /** Beside that file already. */
  | 'beside'
  /** There from now on, without a question. */
  | 'moved'
  /** Where it was, and the user is asked. */
  | 'asks'
  /** Nowhere to be seen. */
  | 'none'

interface Case {
  readonly name: string
  readonly command: string | ((other: OtherDsh) => Promise<void>)
  /** By the path from the directory the project is in. */
  readonly found: Readonly<Record<string, Found>>
  /** Whether the project is in git, and the record with it. */
  readonly git?: 'untracked' | 'committed'
  readonly plan?: string
  /** What the comment is about; `null`: the whole file. */
  readonly quote?: string | null
  readonly files?: Readonly<Record<string, string>>
  readonly platform?: NodeJS.Platform
}

/** What another dsh does to files, which gives them new numbers. */
interface OtherDsh {
  edit(path: string, oldString: string, newString: string): Promise<void>
  write(path: string, text: string): Promise<void>
  move(from: string, to: string): Promise<void>
  sh(command: string): Promise<unknown>
}

const plan = 'repo/docs/plan.md'
const release = 'repo/docs/release.md'

const inGit = (name: string, command: string, found: Partial<Record<'untracked' | 'committed', Case['found']>>): Case[] =>
  (['untracked', 'committed'] as const).flatMap(git => found[git] === undefined ? [] : [{ name: `${name}, record ${git}`, command, git, found: found[git] }])

const always = (found: Case['found']) => ({ untracked: found, committed: found })

const TEMPLATE = '# Weekly meeting\n\n## Who was there\n\nWrite the names of everybody here.\n\n## What was decided\n\nOne decision a line, with the person who does it.\n\n## Open questions\n\nWhat has to be answered before the next meeting.\n'
const DECIDED = 'One decision a line, with the person who does it.'
const week1 = TEMPLATE.replace('Write the names of everybody here.', 'Anna, Boris and Chen.')
const week2 = TEMPLATE.replace('Write the names of everybody here.', 'Only Dora, the others were ill.')

const cases: readonly Case[] = [
  // The same file under another name.
  { name: 'renamed', command: 'mv docs/plan.md docs/release.md', found: { [release]: 'moved' } },
  { name: 'moved to another folder', command: 'mkdir archive; mv docs/plan.md archive/plan.md', found: { 'repo/archive/plan.md': 'moved' } },
  { name: 'folder renamed', command: 'mv docs guides', found: { 'repo/guides/plan.md': 'beside' } },
  { name: 'project renamed', command: 'mv "$R" "$B/renamed"', found: { 'renamed/docs/plan.md': 'beside' } },
  { name: 'upper case only', command: 'mv docs/plan.md docs/Plan.md', found: { 'repo/docs/Plan.md': 'beside' }, platform: 'darwin' },
  { name: 'renamed and added to in place', command: 'mv docs/plan.md docs/release.md; echo "One more line." >> docs/release.md', found: { [release]: 'moved' } },
  { name: 'all files moved, hidden ones forgotten', command: 'mkdir archive; mv docs/*.md archive/', found: { 'repo/archive/plan.md': 'moved', 'repo/archive/other.md': 'none' } },
  { name: 'second name, first one removed', command: 'ln docs/plan.md docs/hard.md; rm docs/plan.md', found: { 'repo/docs/hard.md': 'moved' } },
  { name: 'folder copied, then the first file renamed', command: 'cp -R docs docs2; mv docs/plan.md docs/release.md', found: { [release]: 'moved', 'repo/docs2/plan.md': 'beside' } },
  { name: 'copied, then the first one moved', command: 'cp docs/plan.md docs/copy.md; mkdir archive; mv docs/plan.md archive/plan.md', found: { 'repo/archive/plan.md': 'moved', 'repo/docs/copy.md': 'asks' } },
  { name: 'one of two with the same text moved', command: 'mkdir archive; mv docs/plan.md archive/plan.md', files: { 'docs/twin.md': PLAN }, found: { 'repo/archive/plan.md': 'moved', 'repo/docs/twin.md': 'asks' } },
  { name: 'filled template renamed', command: 'mv docs/plan.md docs/week1.md', plan: week1, quote: DECIDED, files: { 'docs/template.md': TEMPLATE, 'docs/week2.md': week2 }, found: { 'repo/docs/week1.md': 'moved', 'repo/docs/template.md': 'asks', 'repo/docs/week2.md': 'asks' } },
  { name: 'empty file renamed', command: 'mv docs/plan.md docs/idea.md', plan: '', quote: null, files: { 'docs/empty.md': '' }, found: { 'repo/docs/idea.md': 'moved', 'repo/docs/empty.md': 'none' } },
  { name: 'comment on the whole file, renamed', command: 'mv docs/plan.md docs/release.md', quote: null, found: { [release]: 'moved' } },
  ...inGit('git mv', 'git mv docs/plan.md docs/release.md; git commit -qm mv', always({ [release]: 'moved' })),
  ...inGit('git mv of the folder', 'git mv docs guides; git commit -qm mv', { untracked: { 'repo/guides/plan.md': 'beside' }, committed: { 'repo/guides/plan.md': 'beside' } }),

  // Another file at the same path is still that document.
  { name: 'saved by dsh', command: async other => other.edit('docs/plan.md', 'end of the quarter', 'end of the year'), found: { [plan]: 'beside' } },
  { name: 'saved by an editor', command: 'replace s/quarter/year/ docs/plan.md', found: { [plan]: 'beside' } },
  { name: 'saved with words changed that are in comments too', command: 'replace "s/billing/invoice/g" docs/plan.md', found: { [plan]: 'beside' } },
  { name: 'rewritten whole', command: async other => other.write('docs/plan.md', '# Plan B\n\nAll of it was thrown away and begun again from nothing.\n'), found: { [plan]: 'beside' } },
  { name: 'deleted, another file made there', command: 'rm docs/plan.md; echo "Bread and butter." > docs/plan.md', found: { [plan]: 'beside' } },
  { name: 'deleted, an empty file made there', command: 'rm docs/plan.md; touch docs/plan.md', found: { [plan]: 'beside' } },
  { name: 'another file moved over it', command: 'mv docs/other.md docs/plan.md', found: { [plan]: 'beside' } },
  { name: 'deleted, a new copy of the template there', command: 'rm docs/plan.md; cp docs/template.md docs/plan.md', plan: week1, quote: DECIDED, files: { 'docs/template.md': TEMPLATE }, found: { [plan]: 'beside' } },
  ...inGit('back on the branch with the first name', 'git checkout -qb b; git mv docs/plan.md docs/release.md; git commit -qm mv; git checkout -q main', always({ [plan]: 'beside' })),
  ...inGit('branch where another program changed the text', 'git checkout -qb b; replace s/quarter/year/ docs/plan.md; git add docs/plan.md; git commit -qm x; git checkout -q main; git checkout -q b', always({ [plan]: 'beside' })),
  ...inGit('text stashed', 'echo more >> docs/plan.md; git stash -q', always({ [plan]: 'beside' })),
  ...inGit('stashed with new files', 'echo more >> docs/plan.md; git stash -qu', { untracked: { [plan]: 'none' }, committed: { [plan]: 'beside' } }),
  ...inGit('stashed with new files and brought back', 'echo more >> docs/plan.md; git stash -qu; git stash pop -q', always({ [plan]: 'beside' })),
  ...inGit('new files cleaned away', 'git clean -qfd', { untracked: { [plan]: 'none' }, committed: { [plan]: 'beside' } }),

  // Copies: with the folder they have comments of their own, alone they have none.
  { name: 'copied', command: 'cp docs/plan.md docs/copy.md', found: { 'repo/docs/copy.md': 'none', [plan]: 'beside' } },
  { name: 'copied with its times', command: 'cp -p docs/plan.md docs/copy.md', found: { 'repo/docs/copy.md': 'none', [plan]: 'beside' } },
  { name: 'cloned on the disk', command: 'cp -c docs/plan.md docs/copy.md', found: { 'repo/docs/copy.md': 'none', [plan]: 'beside' }, platform: 'darwin' },
  { name: 'folder copied', command: 'cp -R docs docs2', found: { 'repo/docs2/plan.md': 'beside', [plan]: 'beside' } },
  { name: 'folder packed and unpacked', command: 'mkdir out; tar cf "$B/a.tar" docs; tar xf "$B/a.tar" -C out', found: { 'repo/out/docs/plan.md': 'beside' } },
  { name: 'file sent elsewhere', command: 'mkdir "$B/there"; cat docs/plan.md > "$B/there/plan.md"', found: { 'there/plan.md': 'none' } },
  ...inGit('git clone', 'git clone -q "$R" "$B/clone"', { untracked: { 'clone/docs/plan.md': 'none' }, committed: { 'clone/docs/plan.md': 'beside' } }),
  ...inGit('git worktree', 'git worktree add -q "$B/clone" -b wt', { untracked: { 'clone/docs/plan.md': 'none' }, committed: { 'clone/docs/plan.md': 'beside' } }),

  // Probably the same document, but nothing proves it.
  ...inGit('branch with another name', 'git checkout -qb b; git mv docs/plan.md docs/release.md; git commit -qm mv; git checkout -q main; git checkout -q b', always({ [release]: 'asks' })),
  ...inGit('renamed in a clone by somebody without this plugin', 'git clone -q "$R" "$B/clone"; cd "$B/clone"; git mv docs/plan.md docs/release.md; git commit -qm mv', { committed: { 'clone/docs/release.md': 'asks' } }),
  ...inGit('branch with another name, and a copy', 'git checkout -qb b; git mv docs/plan.md docs/new.md; git commit -qm mv; git checkout -q main; git checkout -q b; cp docs/new.md docs/copy.md', { untracked: { 'repo/docs/new.md': 'asks', 'repo/docs/copy.md': 'asks' } }),
  { name: 'saved, then renamed', command: async (other) => { await other.edit('docs/plan.md', 'end of the quarter', 'end of the year'); await other.sh('mv docs/plan.md docs/release.md') }, found: { [release]: 'asks' } },
  { name: 'renamed, then saved', command: async (other) => { await other.sh('mv docs/plan.md docs/release.md'); await other.edit('docs/release.md', 'end of the quarter', 'end of the year') }, found: { [release]: 'asks' } },
  { name: 'moved by another dsh', command: async other => other.move('docs/plan.md', 'docs/release.md'), found: { [release]: 'asks' } },
  { name: 'moved and changed by another dsh', command: async (other) => { await other.move('docs/plan.md', 'docs/release.md'); await other.edit('docs/release.md', 'end of the quarter', 'end of the year') }, found: { [release]: 'asks' } },
  { name: 'moved by copying', command: 'cp docs/plan.md docs/release.md; rm docs/plan.md', found: { [release]: 'asks' } },
  { name: 'folder renamed, then the file', command: 'mv docs guides; mv guides/plan.md guides/release.md', found: { 'repo/guides/release.md': 'asks' } },
  { name: 'folder copied, then the file renamed in the copy', command: 'cp -R docs docs2; mv docs2/plan.md docs2/release.md', found: { 'repo/docs2/release.md': 'asks', [plan]: 'beside' } },
  { name: 'renamed, another file made there', command: 'mv docs/plan.md docs/old-plan.md; echo "Nothing decided so far." > docs/plan.md', found: { 'repo/docs/old-plan.md': 'asks', [plan]: 'beside' } },
  { name: 'names swapped, one has comments', command: 'mv docs/plan.md x; mv docs/other.md docs/plan.md; mv x docs/other.md', found: { 'repo/docs/other.md': 'asks', [plan]: 'beside' } },
  { name: 'second name', command: 'ln docs/plan.md docs/hard.md', found: { 'repo/docs/hard.md': 'asks', [plan]: 'beside' } },

  // The same words prove nothing, so these are asked about too. The user says no.
  { name: 'in the Trash, a copy of the text stays', command: 'cp docs/plan.md docs/copy.md; mkdir "$B/.Trash"; mv docs/plan.md "$B/.Trash/plan.md"', found: { 'repo/docs/copy.md': 'asks' } },
  { name: 'deleted, another file has the same text', command: 'rm docs/plan.md', files: { 'docs/twin.md': PLAN }, found: { 'repo/docs/twin.md': 'asks' } },
  { name: 'filled template deleted', command: 'rm docs/plan.md', plan: week1, quote: DECIDED, files: { 'docs/template.md': TEMPLATE, 'docs/week2.md': week2 }, found: { 'repo/docs/template.md': 'asks', 'repo/docs/week2.md': 'asks' } },

  // Less than half of it is there, or nothing at all.
  { name: 'renamed, and the commented sentence reworded', command: 'mv docs/plan.md docs/release.md; replace "s/Switch the billing jobs first.*/Mail goes first./" docs/release.md', found: { [release]: 'none' } },
  { name: 'renamed, and most of the text rewritten', command: 'mv docs/plan.md docs/release.md; printf "# Release\\n\\nEverything is different now.\\n" > docs/new; mv docs/new docs/release.md', found: { [release]: 'none' } },
  { name: 'deleted', command: 'rm docs/plan.md', found: { 'repo/docs/other.md': 'none' } },
  { name: 'empty file deleted, another empty one', command: 'rm docs/plan.md', plan: '', quote: null, files: { 'docs/empty.md': '' }, found: { 'repo/docs/empty.md': 'none' } },
]

describe('comments on their way after a file', () => {
  it('are taken from the old path in the end when that was interrupted', async () => {
    const { sh, add, read, change, hasRecord } = await world()
    const id = await add('docs/plan.md', SAID, QUOTE)
    await add('docs/plan.md', 'And that?', 'Risks')
    await sh('mv docs/plan.md docs/release.md; cp docs/.plan.md.comments docs/.release.md.comments')
    assert.deepEqual([texts(await read('docs/release.md')), hasRecord('docs/plan.md')], [[SAID, 'And that?'], false])
    await change('docs/release.md', { kind: 'delete', id })
    const { threads, stray } = await read('docs/release.md')
    assert.deepEqual([texts({ threads }), stray], [['And that?'], undefined])
  })

  it('bring back no folder that has another name since', async () => {
    const { root, at, comments, sh, add, read, warnings } = await world()
    await add('docs/plan.md', SAID, QUOTE)
    await sh('mkdir guides; mv docs/plan.md guides/release.md')
    const number = await numberOf(at('guides/release.md'))
    await sh('mv guides handbook')
    comments.look(at('guides/release.md'), Promise.resolve(root), Promise.resolve(number))
    assert.deepEqual(texts(await read('handbook/release.md')), [SAID])
    assert.deepEqual([existsSync(at('guides')), warnings.length], [false, 1])
  })
})

const dsh = new Context()
await dsh.plugin(LocalFileSystem, {})

/** The project with a comment on `docs/plan.md`, after something was done to it. */
async function after({ command, git, plan: text = PLAN, quote = QUOTE, files = {} }: Case) {
  const project = await world({ 'docs/plan.md': text, 'docs/other.md': OTHER, ...files })
  if (git !== undefined) await project.sh('git init -q -b main; git add -A; git commit -qm start')
  await project.add('docs/plan.md', SAID, quote ?? undefined)
  if (git === 'committed') await project.sh('git add -A; git commit -qm comments')
  const target = async (path: string) => dsh.fs.resolve(path, { cwd: project.root })
  await (typeof command === 'string' ? project.sh(command) : command({
    edit: async (path, oldString, newString) => { await dsh.fs.editText(await target(path), { oldString, newString, replaceAll: false }) },
    write: async (path, content) => { await dsh.fs.writeText(await target(path), content) },
    move: async (from, to) => { await dsh.fs.moveFile(await target(from), await target(to), {}) },
    sh: project.sh,
  }))
  return project
}

describe('comments after something was done to their file', { concurrency: 8 }, () => {
  for (const item of cases) {
    for (const [path, expected] of Object.entries(item.found)) {
      it(`${item.name}: ${path} ${expected}`, { skip: item.platform !== undefined && item.platform !== process.platform }, async () => {
        // A look can change what the next one finds, so each path has a project of its own.
        const { base, comments, start, warnings } = await after(item)
        const root = join(base, path.split('/')[0]!)
        const [file, first] = [join(base, path), join(root, 'docs/plan.md')]
        const wasBeside = existsSync(recordOf(file))
        const { threads, stray } = await comments.read(file, root)
        const found: Found = threads.length > 0 ? wasBeside ? 'beside' : 'moved' : stray === undefined ? 'none' : 'asks'
        assert.equal(found, expected)
        if (found === 'beside' || found === 'moved') {
          assert.deepEqual(texts({ threads }), [SAID])
          assert.equal(existsSync(recordOf(file)), true)
          if (found === 'moved') assert.equal(existsSync(recordOf(first)), false, 'nothing is left at the old path')
          assert.deepEqual(await start().read(file, root), { threads, record: recordOf(file) }, 'and it stays that way')
        }
        if (stray !== undefined) {
          assert.equal(existsSync(recordOf(stray.from)), true)
          assert.deepEqual(stray, { from: stray.from, name: stray.from.slice(root.length + 1), count: 1, isGone: !existsSync(stray.from) })
          const refused = await comments.change(file, root, { kind: 'refuse', from: stray.from })
          assert.equal(refused.stray, undefined)
          assert.equal((await start().read(file, root)).stray, undefined, 'nor is anybody asked after the next start')
          assert.equal(existsSync(recordOf(stray.from)), true)
          const attached = await comments.change(file, root, { kind: 'attach', from: stray.from })
          assert.deepEqual([texts(attached), attached.stray], [[SAID], undefined])
          assert.equal(existsSync(recordOf(stray.from)), false)
          assert.deepEqual(texts(await start().read(file, root)), [SAID])
        }
        assert.deepEqual(warnings, [])
      })
    }
  }
})
