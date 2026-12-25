/** A project on a real disk for the tests, with a shell and git that do things to it without this plugin hearing of it. */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after } from 'node:test'
import { promisify } from 'node:util'
import { Comments } from '../src/host/disk/comments.ts'
import { recordOf } from '../src/host/disk/record.ts'
import type { FileChange } from '../src/both/contract.ts'
import type { Thread } from '../src/shared-with-plugins/both/threads.ts'
import { passageIn } from '../src/shared-with-plugins/host/thread-changes.ts'

export const PLAN = `# Release plan

We move the scheduler to the new queue before the end of the quarter.

## Why

The old queue drops messages when a worker restarts in the middle of a batch.
Customers noticed it twice in September, and support spent four days on it.

## Steps

1. Run both queues side by side for two weeks and compare their counts.
2. Switch the billing jobs first, because they are the easiest to replay.
3. Switch the mail jobs once billing has been quiet for three days.
4. Remove the old queue and its dashboards.

## Risks

The replay tool has never been used on more than ten thousand messages.
Nobody has written down who decides to roll back during a weekend.
`
export const QUOTE = 'Switch the billing jobs first, because they are the easiest to replay.'
export const OTHER = `# Holiday rota

Anna covers the first week, Boris the second one.
Phones are forwarded to whoever is on duty that day.
`

/** Like `sed -i`, which every system spells differently: a new file takes the place of the old one. */
const PRELUDE = 'replace() { sed "$1" "$2" > "$2.new"; mv "$2.new" "$2"; }\n'

const run = promisify(execFile)
const bases: string[] = []
after(async () => { for (const base of bases) await rm(base, { recursive: true, force: true }) })

/** @param files - of the project, by their path in it. */
export async function world(files: Readonly<Record<string, string>> = { 'docs/plan.md': PLAN, 'docs/other.md': OTHER }) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'md-comments-')))
  bases.push(base)
  const root = join(base, 'repo')
  /** Where this plugin keeps what it knows of the files. */
  const memory = join(base, 'home', 'index.json')
  const warnings: unknown[] = []
  /** The plugin as another start of dsh, or another dsh, has it. */
  const start = (index = memory): Comments => new Comments(index, (error) => { warnings.push(error) })
  const at = (path: string): string => join(root, path)
  await mkdir(root)
  const write = async (path: string, text: string): Promise<void> => {
    await mkdir(dirname(at(path)), { recursive: true })
    await writeFile(at(path), text)
  }
  for (const [path, text] of Object.entries(files)) await write(path, text)

  const comments = start()
  const change = (path: string, value: FileChange, by = comments) => by.change(at(path), root, value)
  return {
    base, root, memory, warnings, start, at, write, comments, change,
    read: (path: string, by = comments) => by.read(at(path), root),
    /** The user comments on the first place that says `quote`, or on the whole file. @returns the id. */
    add: async (path: string, text: string, quote?: string, by = comments): Promise<string> => {
      const passage = quote === undefined ? undefined : passageIn(await readFile(at(path), 'utf8'), quote)
      assert.equal(passage === undefined, quote === undefined, `"${path}" says "${quote}"`)
      const { id } = await change(path, { kind: 'add', text, ...passage === undefined ? {} : { passage } }, by)
      return id!
    },
    /** Something is done in the project by a program that knows nothing of comments. */
    sh: async (command: string): Promise<string> => {
      const identity = Object.fromEntries(['AUTHOR', 'COMMITTER'].flatMap(who => [[`GIT_${who}_NAME`, 'Test'], [`GIT_${who}_EMAIL`, 'test@example.invalid']]))
      const env = { ...process.env, ...identity, B: base, R: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(base, 'gitconfig') }
      return (await run('/bin/bash', ['-euc', PRELUDE + command], { cwd: root, env })).stdout
    },
    record: (path: string): Promise<string> => readFile(recordOf(at(path)), 'utf8'),
    hasRecord: (path: string): boolean => existsSync(recordOf(at(path))),
  }
}

/** What the comments start with. */
export const texts = ({ threads }: { readonly threads: readonly Thread[] }): string[] => threads.map(({ messages }) => messages[0]!.text)

export const code = (expected: string) => (error: unknown): boolean => (error as { code?: string }).code === expected

/** Nobody can be kept from writing as root. */
export const isRoot = process.getuid?.() === 0
