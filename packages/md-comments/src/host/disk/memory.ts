/**
 * What is known of the files that have comments, to find those again after a file was renamed. A disk gives every file
 * a number, which goes with it to its new name. It is kept outside the user's folders, as it means nothing elsewhere.
 */
import { existsSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { dirname } from 'node:path'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { hasRecord } from './record.ts'
import type { Thread } from '../../shared-with-plugins/both/threads.ts'

const FORM = 1

/** Saving gives a file a new number, so there can be many that it had. */
const MOST_NUMBERS = 50

/** With more files than this, those without comments go, wherever they are. */
const MANY_FILES = 1000

interface Known {
  /** The file at this path, as it was seen last. */
  readonly now: Resident
  /** What was here before, the latest last. */
  readonly was: readonly Resident[]
}

/** A file that is or was at a path. */
interface Resident {
  /** Its number, as far as that proves anything. */
  readonly number?: string
  /** The comments there were by then. They tell its record from one that has come with another file. */
  readonly ids: readonly string[]
  /** Where somebody has seen it after it was here. The next save gives it a number that nobody knows. */
  readonly path?: string
}

/** A file somebody looks at. */
export interface Seen {
  readonly file: string
  /** Its number when that was, or undefined when there is none that proves anything. */
  readonly number: string | undefined
}

export class Memory {
  readonly #files = new Map<string, Known>()
  /** By a path with comments: the files that the user says these are not about, by their paths, and by their numbers where those would prove it. */
  readonly #refused = new Map<string, readonly string[]>()
  readonly #isKept: boolean
  #hasChanged = false

  /** @param isKept - whether it is not to be written, as what is there would be lost. */
  private constructor(value: unknown, isKept = false) {
    const { form, files, refused } = (value ?? {}) as { readonly [Key in 'form' | 'files' | 'refused']?: unknown }
    // What a later version knows is of no use here.
    const isNewer = typeof form === 'number' && form > FORM
    this.#isKept = isKept || isNewer
    if (isNewer) return
    for (const [path, known] of entries(files)) {
      const { now, was } = (known ?? {}) as { readonly [Key in keyof Known]?: unknown }
      if (isResident(now)) this.#files.set(path, { now, was: Array.isArray(was) ? was.filter(isResident) : [] })
    }
    for (const [path, others] of entries(refused)) {
      if (Array.isArray(others)) this.#refused.set(path, others.filter(other => typeof other === 'string'))
    }
  }

  /** @returns an empty one when there is none, or none that can be read: it only helps to find what is still there. */
  static async read(path: string): Promise<Memory> {
    try {
      return new Memory(JSON.parse(await readFile(path, 'utf8')))
    } catch (error: unknown) {
      // What makes no sense is of no use to anybody. Whatever else is wrong may be over soon.
      return new Memory(undefined, !(error instanceof SyntaxError) && (error as NodeJS.ErrnoException).code !== 'ENOENT')
    }
  }

  async write(path: string): Promise<void> {
    if (!this.#hasChanged || this.#isKept) return
    await writeFileAtomic(path, JSON.stringify({ form: FORM, files: Object.fromEntries(this.#files), refused: Object.fromEntries(this.#refused) }), { mode: 0o600 })
    this.#hasChanged = false
  }

  /** The paths of all files that have comments. */
  get paths(): readonly string[] {
    return [...this.#files.keys()]
  }

  numberAt(path: string): string | undefined {
    return this.#files.get(path)?.now.number
  }

  /** Whether the file at a path is known by this number. */
  isKnown(path: string, number: string | undefined): boolean {
    const known = this.#files.get(path)
    return known !== undefined && known.now.number === number
  }

  /**
   * Which of the comments beside a path are about a file that is at another one, but was at this one before; undefined
   * when it was not.
   * @param there - the number of the file that is at that path now.
   */
  commentsOf(path: string, seen: Seen, threads: readonly Thread[], there?: string): readonly Thread[] | undefined {
    const known = this.#files.get(path)
    const before = this.#residentAt(path, seen, there)
    if (known === undefined || before === undefined) return undefined
    return before === known.now ? aboutIt(before, threads) : threads.filter(({ id }) => before.ids.includes(id))
  }

  /** Whether a file that is at another path was at this one before. */
  hasHad(path: string, seen: Seen): boolean {
    return this.#residentAt(path, seen) !== undefined
  }

  #residentAt(path: string, { file, number }: Seen, there?: string): Resident | undefined {
    const known = this.#files.get(path)
    if (known === undefined) return undefined
    const all = [...known.was, known.now]
    return (number === undefined ? undefined : all.findLast(resident => resident.number === number))
      // Unless it is back, and another one is where it was seen.
      ?? all.findLast(resident => resident.path === file && resident.number !== there)
  }

  /** Whether all of the comments were beside a path when its file was seen last. */
  isAll(path: string, threads: readonly Thread[]): boolean {
    return threads.every(({ id }) => this.#files.get(path)?.now.ids.includes(id))
  }

  /** Whether more of the comments are known from one path than from another. */
  areRather(threads: readonly Thread[], path: string, other: string): boolean {
    const count = (at: string): number => threads.filter(({ id }) => this.#files.get(at)?.now.ids.includes(id)).length
    return count(path) > count(other)
  }

  /** The file at a path has this number, and these are the comments beside it. */
  see(path: string, number: string | undefined, threads: readonly Thread[]): void {
    this.#find(path, number, threads)
    if (number !== undefined) this.#accept(path, number)
    const known = this.#files.get(path)
    const now: Resident = { ...number === undefined ? {} : { number }, ids: threads.map(({ id }) => id) }
    if (known !== undefined && JSON.stringify(known.now) === JSON.stringify(now)) return
    if (known === undefined) for (const other of this.paths) if (this.#isGone(other)) this.#files.delete(other)
    const before = known === undefined || known.now.number === undefined || known.now.number === number ? [] : aboutIt(known.now, threads).map(({ id }) => id)
    const was = known?.was ?? []
    this.#files.set(path, { now, was: before.length === 0 ? was : latest([...was, { ...known!.now, ids: before }]) })
    this.#hasChanged = true
  }

  /** When a folder has another name, its files have their comments beside them, and what is known of them is about their old paths. */
  #find(path: string, number: string | undefined, threads: readonly Thread[]): void {
    const from = number === undefined ? undefined : this.paths.find(other => other !== path && this.numberAt(other) === number && !existsSync(other) && !hasRecord(other))
    if (from === undefined) return
    if (this.areRather(threads, from, path)) this.#files.set(path, this.#files.get(from)!)
    this.#files.delete(from)
    this.#refuseAgain(new Map([[from, path]]))
    this.#hasChanged = true
  }

  /** A file is back where it was, and has the comments beside it now. That these are not about it does not count any more. */
  #accept(path: string, number: string): void {
    if (!this.isRefused(path, number)) return
    const known = this.#files.get(path)
    const elsewhere = known === undefined ? [] : [...known.was, known.now].flatMap(resident => resident.number === number ? resident.path ?? [] : [])
    this.#refused.set(path, this.#refused.get(path)!.filter(other => other !== number && !elsewhere.includes(other)))
    this.#hasChanged = true
  }

  /** Whether nothing is to be found again at a path. A branch can have the file without its comments, and a disk can be away for a while. */
  #isGone(path: string): boolean {
    return !hasRecord(path) && (this.#files.size > MANY_FILES || !existsSync(path) && existsSync(dirname(path)))
  }

  /** A file that was at a path before has been seen at another one. */
  meet(path: string, { file, number }: Seen): void {
    const known = this.#files.get(path)
    if (known === undefined) return
    const met = (resident: Resident): Resident => resident.number === number ? { ...resident, path: file } : resident
    this.#files.set(path, { now: met(known.now), was: known.was.map(met) })
    this.#hasChanged = true
  }

  /** Whether that is still to be put down. */
  isNews(path: string, { file, number }: Seen): boolean {
    const known = this.#files.get(path)
    return known !== undefined && [...known.was, known.now].some(resident => resident.number === number && resident.path !== file)
  }

  /** The file at a path has no comments any more. */
  forget(path: string): void {
    if (this.#files.delete(path)) this.#hasChanged = true
  }

  /**
   * All comments beside one path are beside another one now, which may have some already.
   * @param ids - what each of them was called, and what it is called now.
   */
  rename(from: string, to: string, ids: ReadonlyMap<string, string>): void {
    const [known, own] = [this.#files.get(from), this.#files.get(to)]
    if (known !== undefined) {
      const named = (resident: Resident): Resident => ({ ...resident, ids: resident.ids.flatMap(id => ids.get(id) ?? []) })
      const was = [...own?.was ?? [], ...known.was.map(named)]
      this.#files.set(to, own === undefined ? { now: named(known.now), was } : { now: own.now, was: latest([...was, { ...known.now, ids: [...ids.values()] }]) })
    }
    this.#files.delete(from)
    this.#refuseAgain(new Map([[from, to]]))
    this.#hasChanged = true
  }

  /** Two files have changed places. */
  swap(a: string, b: string): void {
    const [one, other] = [this.#files.get(a), this.#files.get(b)]
    if (one === undefined || other === undefined) return
    this.#files.set(a, other).set(b, one)
    this.#refuseAgain(new Map([[a, b], [b, a]]))
    this.#hasChanged = true
  }

  /** @param file - what the comments beside a path are not about: the path of a file, or its number. */
  refuse(from: string, file: string): void {
    if (this.isRefused(from, file)) return
    this.#refused.set(from, [...this.#refused.get(from) ?? [], file])
    this.#hasChanged = true
  }

  isRefused(from: string, file: string): boolean {
    return this.#refused.get(from)?.includes(file) === true
  }

  /** What was refused is about the files, some of which have another path now. */
  #refuseAgain(paths: ReadonlyMap<string, string>): void {
    const refused = [...this.#refused]
    this.#refused.clear()
    for (const [from, others] of refused) for (const other of others) this.refuse(paths.get(from) ?? from, paths.get(other) ?? other)
  }
}

/**
 * The number of a file, or undefined when there is none that proves it to be the same. The number of a deleted file goes
 * to another one sooner or later: only with the time a file was made it is that file's alone, and not every disk keeps that.
 */
export async function numberOf(path: string): Promise<string | undefined> {
  const info = await stat(path, { bigint: true }).catch(() => undefined)
  return info === undefined || !info.isFile() || info.birthtimeNs === 0n ? undefined : `${info.dev}:${info.ino}:${info.birthtimeNs}`
}

/** The comments beside a path, if the ones that were there with a file are among them. Otherwise they have come with another one. */
const aboutIt = ({ ids }: Resident, threads: readonly Thread[]): readonly Thread[] => threads.some(({ id }) => ids.includes(id)) ? threads : []

const latest = (was: Known['was']): Known['was'] => was.slice(-MOST_NUMBERS)

const entries = (value: unknown): [string, unknown][] => typeof value === 'object' && value !== null ? Object.entries(value) : []

const isResident = (value: unknown): value is Resident => {
  const { number, ids, path } = (value ?? {}) as { readonly [Key in keyof Resident]?: unknown }
  return [number, path].every(item => item === undefined || typeof item === 'string') && Array.isArray(ids) && ids.every(id => typeof id === 'string')
}
