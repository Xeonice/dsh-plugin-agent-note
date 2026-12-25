/**
 * What a record says, and how the comments of two of them become one. Notes read a record with this as well, when one
 * came along with a note, so nothing in here needs more than Node.
 */
import { lstat, readFile } from 'node:fs/promises'
import { readThreads } from './thread-changes.ts'
import type { Message, Thread } from '../both/threads.ts'

/** The form this version writes, and the last one it can change without losing something. */
const FORM = 1

/** What there is in a record. */
export interface Read {
  readonly threads: readonly Thread[]
  /** What else is in the record. Only another version knows what that is. */
  readonly rest: Readonly<Record<string, unknown>>
  /** Written by a later version, in a form where this one cannot tell what it would lose. */
  readonly isNewer: boolean
  /** Part of it cannot be read. It is put aside before another one takes its place. */
  readonly isDamaged: boolean
}

/**
 * What is in a file, or undefined when there is none. A link counts as none: it can lead to anything on this machine,
 * and what is beside a file may be copied, committed and sent to others.
 */
export async function ownData(path: string): Promise<Buffer | undefined> {
  try {
    return (await lstat(path)).isFile() ? await readFile(path) : undefined
  } catch (error: unknown) {
    // Beside a file with a very long name there can be none.
    if (['ENOENT', 'ENAMETOOLONG'].includes(String((error as NodeJS.ErrnoException).code))) return undefined
    throw error
  }
}

/** The text of a record in the form of this version. */
export function textOf(threads: readonly Thread[], rest: Read['rest']): string {
  const head = JSON.stringify({ form: FORM, ...rest, threads: [] }).replace(/\]\}$/, '')
  return [head, ...threads.length === 0 ? [] : [threads.map(thread => JSON.stringify(thread)).join(',\n')], ']}', ''].join('\n')
}

/** What the text of a record says, as far as this version can tell. */
export function recordIn(text: string): Read {
  const value = parsed(text)
  // A later version may keep the comments in a way that says nothing to this one.
  if (!isObject(value) || !isLater(value.form) && value.threads !== undefined && !Array.isArray(value.threads)) return linesIn(text)
  const { form, threads: given = [], ...rest } = value
  const threads = readThreads(given)
  return { threads, rest, isNewer: isLater(form), isDamaged: !isAllOf(given, threads) }
}

/** Whether nothing that somebody may have said was left out. */
const isAllOf = (given: unknown, threads: readonly Thread[]): boolean => Array.isArray(given) && given.length === threads.length
  && threads.every(({ messages }, index) => messages.length === (given[index] as Thread).messages.length)

const isLater = (form: unknown): boolean => typeof form === 'number' && form > FORM

/** The line that names the form, in whichever way a later version writes the rest. */
const FORM_LINE = /^\s*\{?\s*"form"\s*:\s*(\d+)\b/

/** Signs git writes around what it could not merge. */
const CONFLICT = /^(?:<{7}|\|{7}|={7}|>{7})(?: |$)/

/** A record that is no JSON as a whole: git has left both sides of a merge in it, or a part of it is gone. */
function linesIn(text: string): Read {
  const threads = new Map<string, Thread>()
  let [rest, isNewer, isDamaged]: [Read['rest'], boolean, boolean] = [{}, false, false]
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === '' || line === ']}' || CONFLICT.test(line)) continue
    isNewer ||= isLater(Number(FORM_LINE.exec(line)?.[1]))
    // The first line opens what the last one closes.
    const value = parsed(`${line}]}`) ?? parsed(line.replace(/,$/, ''))
    const isHead = isObject(value) && Array.isArray(value.threads)
    if (isHead) {
      const { form, threads: _, ...others } = value
      rest = { ...rest, ...others }
      isNewer ||= isLater(form)
    }
    const given = isHead ? value.threads : [value]
    const found = readThreads(given)
    isDamaged ||= !isAllOf(given, found)
    for (const thread of found) {
      const other = threads.get(thread.id)
      threads.set(thread.id, other === undefined ? thread : joined(other, thread))
    }
  }
  return { threads: [...threads.values()], rest, isNewer, isDamaged }
}

export const isSame = (a: Message, b: Message): boolean => a.at === b.at && a.by === b.by && a.text === b.text

/** Whether one thread says all that another one does. */
export const hasAllOf = (thread: Thread, other: Thread): boolean => other.messages.every(message => thread.messages.some(said => isSame(said, message)))

/** Whether two threads are one, of which each may have gone on by itself. */
const isOne = (a: Thread, b: Thread): boolean => a.messages.some(message => b.messages.some(said => isSame(said, message)))

/** One thread of two that have gone on from the same one. */
function joined(a: Thread, b: Thread): Thread {
  const messages = hasAllOf(a, b) ? a.messages
    : hasAllOf(b, a) ? b.messages
    : [...a.messages, ...b.messages.filter(message => !a.messages.some(said => isSame(said, message)))].sort((one, other) => one.at - other.at)
  const sent = (b.sent?.messages ?? 0) > (a.sent?.messages ?? 0) ? b.sent : a.sent ?? b.sent
  return { ...a, ...b, messages, ...sent === undefined ? {} : { sent: { ...sent, messages: sentOf(messages, [a, b]) } } }
}

/** How many of the messages were sent. What the user has said on one side only does not count as such for being among them. */
function sentOf(messages: readonly Message[], sides: readonly Thread[]): number {
  const got = sides.flatMap(side => side.messages.slice(0, side.sent?.messages ?? 0))
  const isGot = (message: Message): boolean => got.some(said => isSame(said, message))
  const unsent = messages.findIndex(message => message.by === 'user' && !isGot(message))
  const last = messages.findLastIndex(isGot) + 1
  return unsent === -1 ? last : Math.min(last, unsent)
}

/**
 * The comments of two files that are one now. A thread that both have stays one, and no id is used twice.
 * @returns `ids`: what the others were called, and what they are called now.
 */
export function joinThreads(threads: readonly Thread[], others: readonly Thread[]): { readonly threads: readonly Thread[]; readonly ids: ReadonlyMap<string, string> } {
  const all = [...threads]
  const ids = new Map<string, string>()
  for (const other of others) {
    const same = all.find(thread => isOne(thread, other))
    const id = same?.id ?? freeId(other.id, all)
    if (same === undefined) all.push({ ...other, id })
    else all[all.indexOf(same)] = { ...joined(same, other), id }
    ids.set(other.id, id)
  }
  return { threads: all, ids }
}

function freeId(id: string, threads: readonly Thread[]): string {
  const isTaken = (wanted: string): boolean => threads.some(thread => thread.id === wanted)
  let free = id
  for (let count = 2; isTaken(free); count += 1) free = `${id}${count}`
  return free
}

export function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

export const isObject = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === 'object' && value !== null && !Array.isArray(value)
