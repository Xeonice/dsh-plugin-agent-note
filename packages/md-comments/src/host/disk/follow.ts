/**
 * Finds the comments on a file again after it was renamed or moved by something that knows nothing of them. They come
 * along by themselves only where a number proves that it is the same file, and nothing else is at the path they are
 * kept beside. In all other cases the user is asked, as a file that says the same can be a copy, or the next one made
 * from a template. Comments nobody asks for stay where they are.
 */
import { existsSync } from 'node:fs'
import { readFile, readdir, realpath, stat } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, normalize, relative, sep } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { Passages } from '../../../../md-editor/src/shared-with-plugins/both/passages.ts'
import { isInside, isMarkdown } from '../../../../md-editor/src/shared-with-plugins/host/find.ts'
import { Refusal } from '../../../../md-editor/src/shared-with-plugins/host/http.ts'
import { MAX_TEXT_BYTES } from '../../../../md-editor/src/shared-with-plugins/both/markdown-files.ts'
import { isNote } from '../files.ts'
import { linesOf } from '../../shared-with-plugins/both/lines.ts'
import { numberOf, type Memory, type Seen } from './memory.ts'
import { commentedBy, hasRecord, readRecord, recordOf, writeRecord, type Kept } from './record.ts'
import { hasAllOf, joinThreads } from '../../shared-with-plugins/host/record-text.ts'
import type { Stray } from '../../both/contract.ts'
import type { Thread } from '../../shared-with-plugins/both/threads.ts'

/** Folders nobody writes in, which can be larger than all others together. */
const NOT_WRITTEN: ReadonlySet<string> = new Set(['node_modules', '.git'])

/** In how many folders comments are looked for that are at no path that is known. */
const MOST_FOLDERS = 2000

/** What there is to do without asking, now that somebody looks at a file. */
export type Step =
  /** Its comments are beside it, and it is not known by this number yet. */
  | { readonly kind: 'see' }
  /** Its comments are still where it was before. */
  | { readonly kind: 'bring'; readonly from: string }
  /** It and another file with comments have changed places. */
  | { readonly kind: 'trade'; readonly from: string }
  /** So they have, and their comments with them, as those of files whose folders have. */
  | { readonly kind: 'swap'; readonly from: string }
  /** Another file is where it was before. The user is asked about that, also after it was saved. */
  | { readonly kind: 'meet'; readonly from: string }

/** @param seen - `number`: as somebody has found the file, which may have been saved since. */
export async function nextStep(memory: Memory, { file, number }: Seen): Promise<Step | undefined> {
  const own = await readRecord(file)
  if (own.isNewer || number === undefined && !existsSync(file)) return undefined
  const isKnown = memory.isKnown(file, number)
  const hasOwn = own.threads.length > 0
  if (number !== undefined && !own.isDamaged) {
    const before = memory.numberAt(file)
    for (const from of memory.paths) {
      if (from === file || !memory.hasHad(from, { file, number })) continue
      // Whatever keeps that one from being read has nothing to do with this file.
      const kept = await readRecord(from).catch(() => undefined)
      if (kept === undefined || kept.threads.length === 0 || kept.isNewer) continue
      const isGone = !existsSync(from)
      const there = isGone ? undefined : await numberOf(from)
      if (!isKnown && memory.numberAt(from) === number && !memory.isRefused(from, number)) {
        if (hasOwn && there !== undefined && there === before) {
          const place = placeOf(memory, { file, number }, own, { file: from, number: there }, kept)
          if (place !== undefined) return { kind: place === 'behind' ? 'trade' : 'swap', from }
        }
        // One that has them already was interrupted before it could remove them there.
        const isIts = (memory.commentsOf(from, { file, number }, kept.threads)?.length ?? 0) > 0
        if (isGone && isIts && (!hasOwn || missingIn(own, kept.threads).length === 0)) return { kind: 'bring', from }
      }
      if (!isGone && there !== number && memory.isNews(from, { file, number })) return { kind: 'meet', from }
    }
  }
  return hasOwn && !isKnown ? { kind: 'see' } : undefined
}

/** Those of the comments that a file does not have. */
const missingIn = (own: Kept, threads: readonly Thread[]): readonly Thread[] => threads.filter(thread => !own.threads.some(mine => hasAllOf(mine, thread)))

/** Where the comments of two files are that have changed places: `behind`, or `along` with them; undefined when nothing proves either for all of them. */
function placeOf(memory: Memory, a: Seen, one: Kept, b: Seen, other: Kept): 'behind' | 'along' | undefined {
  // Both may be beside the second file already, if this was interrupted before.
  const rest = missingIn(one, other.threads)
  if (!memory.areRather(one.threads, a.file, b.file) || !memory.areRather(rest, b.file, a.file)) return 'along'
  // Others may have come since, from git or another dsh, and be about the file that was there by then.
  if (!memory.isAll(a.file, one.threads) || !memory.isAll(b.file, rest)) return undefined
  // Or the two have changed places before, and are back.
  const isBack = (seen: Seen, { threads }: Kept): boolean => (memory.commentsOf(seen.file, seen, threads)?.length ?? 0) > 0
  return isBack(a, one) || isBack(b, other) ? undefined : 'behind'
}

export async function take(step: Step, memory: Memory, { file, number }: Seen): Promise<void> {
  if (step.kind === 'meet') return memory.meet(step.from, { file, number })
  if (step.kind === 'bring') await bring(memory, file, step.from)
  if (step.kind === 'trade') await trade(memory, file, step.from)
  if (step.kind === 'swap') memory.swap(file, step.from)
  memory.see(file, number, (await readRecord(file)).threads)
}

/**
 * Put the comments beside a path beside this file, which may have some already. At no time are they in neither place.
 * @param isComing - whether a comment does. The others are about what is there now.
 */
export async function bring(memory: Memory, file: string, from: string, isComing: (thread: Thread) => boolean = () => true): Promise<void> {
  const [own, kept] = [await readRecord(file), await readRecord(from)]
  const staying = kept.threads.filter(thread => !isComing(thread))
  const isAll = staying.length === 0 && !existsSync(from)
  const { threads, ids } = joinThreads(own.threads, kept.threads.filter(isComing))
  await writeRecord(file, own, threads, isAll ? { ...kept.rest, ...own.rest } : own.rest)
  // What is known of a file without comments is from another time.
  if (own.threads.length === 0) memory.forget(file)
  if (isAll) memory.rename(from, file, ids)
  else if (staying.length === 0) memory.forget(from)
  // They are where they belong now. If they cannot be removed here, nobody is asked about them again for that.
  await writeRecord(from, kept, staying, isAll ? {} : kept.rest).catch(() => {})
}

async function trade(memory: Memory, a: string, b: string): Promise<void> {
  const [one, other] = [await readRecord(a), await readRecord(b)]
  await writeRecord(b, other, joinThreads(other.threads, one.threads).threads)
  await writeRecord(a, one, other.threads, other.rest)
  await writeRecord(b, { ...other, isDamaged: false, isMargin: false }, one.threads, one.rest)
  memory.swap(a, b)
}

/** Comments beside another path that may be about a file, which does not have all of them. */
interface Lot {
  readonly from: string
  readonly threads: readonly Thread[]
  /** How many of them the file does not have. */
  readonly count: number
  /** Whether this very file was seen at that path. */
  readonly isProven: boolean
  readonly isGone: boolean
}

/** All there are in the folder of a file, and in what is known of the workspace. */
async function lotsFor(memory: Memory, file: string, root: string): Promise<readonly Lot[]> {
  const [own, number, names] = [await readRecord(file), await numberOf(file), await readdir(dirname(file))]
  /** The paths to look at, each with the one it is known by. */
  const paths = new Map([...memory.paths, ...names.flatMap(name => commentedBy(join(dirname(file), name)) ?? [])].map(path => [path, path]))
  for (const known of memory.paths) {
    if (known === file || !isInside(root, known) || !memory.hasHad(known, { file, number }) || hasRecord(known)) continue
    for (const path of await leftBehind(known, root)) paths.set(path, known)
  }
  const lots = new Map<string, Lot>()
  for (const [path, known] of paths) {
    if (path === file || !isInside(root, path)) continue
    // Whatever keeps one from being read is no reason not to ask about another.
    const lot = await lotAt(memory, path, { file, number }, own, known).catch(() => undefined)
    // A folder may have become a link since, and then its files have two paths.
    if (lot === undefined || lot.from === file || lots.get(lot.from)?.isProven === true) continue
    if (isInside(root, lot.from) && !await isNote(lot.from, root)) lots.set(lot.from, lot)
  }
  return [...lots.values()]
}

/**
 * Where the comments may be that were beside a path, when the folder there has another name by now and its file was
 * taken out of it after that: beside a file of the same name that is not there.
 */
async function leftBehind(known: string, root: string): Promise<readonly string[]> {
  const record = basename(recordOf(known))
  let near = dirname(known)
  while (!existsSync(near)) near = dirname(near)
  // Most often it is still next to where it was.
  const folders = near === root ? [root] : [near, root]
  const found: string[] = []
  // This grows while it is read, and a workspace can have any number of folders.
  for (let index = 0; index < Math.min(folders.length, MOST_FOLDERS); index += 1) {
    const folder = folders[index]!
    const path = join(folder, basename(known))
    for (const entry of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
      const inside = join(folder, entry.name)
      if (entry.isDirectory() && !NOT_WRITTEN.has(entry.name) && inside !== near) folders.push(inside)
      if (entry.name === record && !existsSync(path)) found.push(path)
    }
  }
  return found
}

/** @param known - what the path was called when a file was seen there. */
async function lotAt(memory: Memory, path: string, seen: Seen, own: Kept, known: string): Promise<Lot | undefined> {
  const isGone = !existsSync(path)
  if (!isGone && !memory.hasHad(known, seen)) return undefined
  const kept = await readRecord(path)
  const proven = memory.commentsOf(known, seen, kept.threads, isGone ? undefined : await numberOf(path)) ?? []
  const threads = proven.length === 0 && isGone ? kept.threads : proven
  const { length: count } = missingIn(own, threads)
  return kept.isNewer || count === 0 ? undefined : { from: await withoutLinks(path), threads, count, isProven: proven.length > 0, isGone }
}

/** The comments to ask the user about. Those of a file that was at the path come first, then the ones that fit best. */
export async function findStray(memory: Memory, file: string, root: string): Promise<Stray | undefined> {
  // The file has another path when its folder was renamed since.
  const names = [file, await numberOf(file)]
  const lots = (await lotsFor(memory, file, root)).filter(({ from }) => !names.some(name => name !== undefined && memory.isRefused(from, name)))
  const found = lots.find(({ isProven }) => isProven) ?? await bestOf(lots, file)
  return found && { from: found.from, name: relative(root, found.from).replaceAll(sep, '/'), count: found.count, isGone: found.isGone }
}

async function bestOf(lots: readonly Lot[], file: string): Promise<Lot | undefined> {
  if (lots.length === 0 || (await stat(file)).size > MAX_TEXT_BYTES) return undefined
  const passages = new Passages(linesOf(await readFile(file, 'utf8')).join('\n'))
  let best: { readonly lot: Lot; readonly fit: number } | undefined
  for (const lot of lots) {
    const fit = await fitOf(lot.threads, passages)
    if (fit !== undefined && fit > (best?.fit ?? 0)) best = { lot, fit }
  }
  return best?.lot
}

/** How much of what comments are about is found in a text, from 0.5 to 1; undefined when it is less than half, or they are about nothing in it. */
async function fitOf(threads: readonly Thread[], passages: Passages): Promise<number | undefined> {
  const all = threads.flatMap(({ passage }) => passage ?? [])
  let lost = 0
  for (const passage of all) {
    // Looking for what is not there takes longest, and there can be many. Everybody else gets a turn in between.
    await setImmediate()
    if (passages.find(passage).state === 'lost' && (lost += 1) > all.length / 2) return undefined
  }
  return all.length === 0 ? undefined : 1 - lost / all.length
}

/** The user says that the comments beside `from` are about this file. The page only repeats what it was told, but anybody can ask. */
export async function attach(memory: Memory, file: string, from: unknown, root: string): Promise<void> {
  const path = await strayPath(from, root)
  const lot = (await lotsFor(memory, file, root)).find(lot => lot.from === path)
  if (lot === undefined) throw new Refusal(409, 'NO_STRAY', `no comments beside "${path}" can be about this file`)
  const ids = new Set(lot.threads.map(({ id }) => id))
  await bring(memory, file, path, ({ id }) => ids.has(id))
  memory.see(file, await numberOf(file), (await readRecord(file)).threads)
}

/** The user says that they are not. */
export async function refuse(memory: Memory, file: string, from: unknown, root: string): Promise<void> {
  const [path, number] = [await strayPath(from, root), await numberOf(file)]
  memory.refuse(path, file)
  // Another file that says the same can still turn out to be the one. With this one it is known already.
  if (number !== undefined && memory.hasHad(path, { file, number })) memory.refuse(path, number)
}

async function strayPath(from: unknown, root: string): Promise<string> {
  if (typeof from !== 'string' || !isAbsolute(from) || normalize(from) !== from || from.endsWith(sep) || !isMarkdown(from)) throw new Refusal(400, 'BAD_REQUEST', 'from is the absolute path of a Markdown file')
  // A link on the way could lead anywhere, and no path that was found has one.
  if (!isInside(root, from) || await withoutLinks(from) !== from) throw new Refusal(403, 'OUTSIDE', `"${from}" is outside the workspace`)
  if (await isNote(from, root)) throw new Refusal(403, 'A_NOTE', `"${from}" is a note`)
  return from
}

/** The path of a file that may be gone, without links on the way. */
const withoutLinks = async (path: string): Promise<string> => join(await realpath(dirname(path)).catch(() => dirname(path)), basename(path))
