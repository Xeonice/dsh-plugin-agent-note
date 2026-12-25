/**
 * The record of a file: the comments on it, in a hidden file beside it. The file itself stays plain Markdown, and both
 * travel together with their folder, through git and in an archive. Each thread has a line of its own, so that git
 * merges what was said to different ones.
 */
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { access, constants, copyFile, lstat, rename, rm, stat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { fsErrorFromErrno } from '@deepseek-ai/dsh-fs'
import { isObject, ownData, parsed, recordIn, textOf, type Read } from '../../shared-with-plugins/host/record-text.ts'
import { readThreads } from '../../shared-with-plugins/host/thread-changes.ts'
import type { Thread } from '../../shared-with-plugins/both/threads.ts'

/** What is kept beside a file. */
export interface Kept extends Read {
  /** It is the margin of a note, which somebody has put here together with the note. */
  readonly isMargin: boolean
}

const NOTHING: Kept = { threads: [], rest: {}, isNewer: false, isDamaged: false, isMargin: false }

/** Where the comments on a file are kept. */
export const recordOf = (file: string): string => join(dirname(file), `.${basename(file)}.comments`)
const marginOf = (file: string): string => join(dirname(file), `.${basename(file)}.json`)

/**
 * The file a record belongs to, or undefined when the path is not one of a record. Where a disk cannot keep all that
 * macOS knows of a file, there is a second one with `._` before its name: that of a record is none itself.
 */
export function fileOf(path: string): string | undefined {
  return named(path, /^\.(?!_\.)(.+\.(?:md|markdown))\.comments$/is)
}

/** The same for all that comments can be kept in. In a folder, a name with `._` tells nothing for sure. */
export function commentedBy(path: string): string | undefined {
  return named(path, /^\.(?!_)(.+\.(?:md|markdown))\.(?:comments|json)$/is)
}

function named(path: string, pattern: RegExp): string | undefined {
  const name = pattern.exec(basename(path))?.[1]
  return name === undefined ? undefined : join(dirname(path), name)
}

/** Whether anything is kept beside a file, which itself may be gone. */
export const hasRecord = (file: string): boolean => existsSync(recordOf(file)) || existsSync(marginOf(file))

export async function readRecord(file: string): Promise<Kept> {
  const text = await textIn(recordOf(file))
  if (text !== undefined) return { ...NOTHING, ...text.trim() === '' ? {} : recordIn(text) }
  const margin = parsed(await textIn(marginOf(file)) ?? '')
  // Anybody can have a file of that name. What else a margin has is about a note.
  const threads = isObject(margin) ? readThreads(margin.threads) : []
  return threads.length === 0 ? NOTHING : { ...NOTHING, threads, isMargin: true }
}

/**
 * Put comments into the place of those that were read.
 * @param rest - what a record has besides. Without that and without comments, there is no record.
 */
export async function writeRecord(file: string, kept: Kept, threads: readonly Thread[], rest: Kept['rest'] = kept.rest): Promise<void> {
  const record = recordOf(file)
  try {
    // A copy, as what can still be read of it is to be found here until the other one is in its place.
    if (kept.isDamaged) await copyFile(record, `${record}.damaged-${Date.now()}`, constants.COPYFILE_EXCL)
    if (threads.length === 0 && Object.keys(rest).length === 0) await rm(record, { force: true })
    else await replaceFile(record, textOf(threads, rest), await modeFor(file))
    if (kept.isMargin) await rm(marginOf(file), { force: true })
  } catch (error: unknown) {
    throw fsErrorFromErrno('write', record, error)
  }
}

/** Who may read what is said about a file: the same as before, and at first whoever may read the file. */
async function modeFor(file: string): Promise<number> {
  const record = await lstat(recordOf(file)).catch(() => undefined)
  const info = record?.isFile() === true ? record : await stat(file).catch(() => undefined)
  return info === undefined ? 0o666 : info.mode & 0o666 | 0o600
}

async function replaceFile(path: string, text: string, mode: number): Promise<void> {
  // The folder may have another name since. Writing would make one with the old name again.
  await access(dirname(path))
  try {
    await writeFileAtomic(path, text, { mode })
  } catch (error: unknown) {
    if (codeOf(error) !== 'ENAMETOOLONG') throw error
    // The draft has a longer name than the file itself, which may be as long as names can be.
    const draft = join(dirname(path), `.${randomUUID()}`)
    try {
      await writeFileAtomic(draft, text, { mode })
      await rename(draft, path)
    } catch (error: unknown) {
      await rm(draft, { force: true })
      throw error
    }
  }
}

async function textIn(path: string): Promise<string | undefined> {
  try {
    return (await ownData(path))?.toString('utf8')
  } catch (error: unknown) {
    throw fsErrorFromErrno('read', path, error)
  }
}

const codeOf = (error: unknown): unknown => (error as NodeJS.ErrnoException).code
