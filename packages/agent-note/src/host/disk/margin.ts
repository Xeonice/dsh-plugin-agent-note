/**
 * The margins of the notes: comments, the answers to them, and what a note said before agents changed it for those. A margin
 * is a hidden file beside its note, so the note stays plain Markdown, and both move together with a folder.
 */
import { readFile, rename, rm } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { joinThreads, ownData, parsed, recordIn, type Read } from '../../../../md-comments/src/shared-with-plugins/host/record-text.ts'
import { changeThreads, readThreads, textOf } from '../../../../md-comments/src/shared-with-plugins/host/thread-changes.ts'
import { ignoreMissing, replaceFile } from './files.ts'
import { isUnanswered, type Margin, type MarginChange, type Thread } from '../../both/contract.ts'

/** A thread as it is in its file. */
interface KeptThread extends Thread {
  /** How many of its messages there were up to the last answer when the user accepted all changes. */
  readonly accepted?: number
}

/** A margin as it is in its file. */
export interface KeptMargin extends Margin {
  readonly threads: readonly KeptThread[]
  /** What the note said when `before` was made. The user has written the rest of what it says now with another editor. */
  readonly after?: string
  /** Set when `before` is about nothing but what was changed for comments. Until 0.5.0 whatever an agent changed was in it. */
  readonly isOfComments?: true
}

const EMPTY: KeptMargin = { threads: [] }

/** Makes a margin of the one there is; the same one to leave it. An empty one takes no file. */
export type Next = (margin: KeptMargin) => KeptMargin | Promise<KeptMargin>

/** Changes a margin during a turn of its note. */
export type Update = (next: Next) => Promise<KeptMargin>

/** Where the margin of a note is kept. */
export const marginFile = (note: string): string => join(dirname(note), `.${basename(note)}.json`)

/**
 * Where the comments plugin keeps those on a file that is no note. One beside a note came along from elsewhere in the
 * workspace, and what it holds goes into the margin with the next change.
 */
export const broughtFile = (note: string): string => join(dirname(note), `.${basename(note)}.comments`)

/** The note a margin belongs to, or undefined when the path is not one of a margin. */
export function noteOfMargin(path: string): string | undefined {
  const name = /^\.(.+\.md)\.(?:json|comments)$/.exec(basename(path))?.[1]
  return name === undefined ? undefined : join(dirname(path), name)
}

export class Margins {
  /** Changes to a margin take turns, as each starts from what the last one left. */
  readonly #turns = new Map<string, Promise<unknown>>()
  /** The last one that nothing else may happen during. */
  #alone: Promise<unknown> = Promise.resolve()

  /** Read again each time: another dsh on the same home may have changed it. */
  async read(note: string): Promise<KeptMargin> {
    return (await this.#kept(note)).margin
  }

  /** Whether a comment of the user waits for an answer, be it one that only a later version of the comments plugin can change. */
  async isAwaited(note: string): Promise<boolean> {
    const { margin, came } = await this.#kept(note)
    return [...margin.threads, ...came?.isNewer === true ? came.threads : []].some(isUnanswered)
  }

  /** What there is of a note that is gone for good goes as well, whether it can be read or not. */
  async drop(note: string): Promise<void> {
    for (const path of [marginFile(note), broughtFile(note)]) await remove(path)
  }

  async #kept(note: string): Promise<{ margin: KeptMargin; isDamaged: boolean; came?: Read }> {
    const [text, brought] = await Promise.all([readFile(marginFile(note), 'utf8').catch(ignoreMissing), ownData(broughtFile(note))])
    const kept = text === undefined ? EMPTY : marginOf(text)
    const margin = kept ?? EMPTY
    const came = brought === undefined ? undefined : recordIn(brought.toString('utf8'))
    return {
      // One that both have can have gone on in either, and two that only share an id are two.
      margin: came === undefined || came.isNewer || came.threads.length === 0 ? margin : { ...margin, threads: joinThreads(margin.threads, came.threads).threads },
      isDamaged: kept === undefined,
      ...came === undefined ? {} : { came },
    }
  }

  async update(note: string, next: Next): Promise<KeptMargin> {
    return this.during(note, update => update(next))
  }

  /** Do something to a note and its margin, with nobody seeing only one of them done. */
  async during<T>(note: string, run: (update: Update) => Promise<T>): Promise<T> {
    return this.#turn([note], () => run(next => this.#change(note, next)))
  }

  async #change(note: string, next: Next): Promise<KeptMargin> {
    const { margin, isDamaged, came } = await this.#kept(note)
    const changed = await next(margin)
    if (JSON.stringify(changed) === JSON.stringify(margin)) return margin
    // Such as one that git could not merge. The user can still take the comments from it.
    if (isDamaged) await rename(marginFile(note), marginFile(note).replace(/json$/, `damaged-${Date.now()}`))
    if (changed.threads.length === 0 && Object.values(changed).filter(value => value !== undefined).length === 1) await remove(marginFile(note))
    else await replaceFile(marginFile(note), `${JSON.stringify(changed, null, 2)}\n`)
    // Not before the margin has them.
    if (came !== undefined && !came.isNewer && came.threads.length > 0) await this.#putAway(note, came)
    return changed
  }

  /** The margin has all that could be read of what came along with a note. If there was more, the user can still take it from there. */
  async #putAway(note: string, { isDamaged, rest }: Read): Promise<void> {
    if (isDamaged || Object.keys(rest).length > 0) await rename(broughtFile(note), `${broughtFile(note)}.damaged-${Date.now()}`)
    else await remove(broughtFile(note))
  }

  /**
   * Move a note with its margin, with nobody saving it halfway. Whatever is left of a note that was there before goes.
   * @param wanted - where to. Its margin is not to be changed either before the one of the note is there.
   * @param relocate - moves the note, and returns where it is now, as that place may be taken.
   * @param settle - does what is left to do where it is now.
   */
  async move(from: string, wanted: string, relocate: () => Promise<string>, settle: (to: string, update: Update) => Promise<void>): Promise<string> {
    return this.#turn([from, wanted], async () => {
      const to = await relocate()
      for (const fileOf of [marginFile, broughtFile]) {
        const data = await (fileOf === marginFile ? readFile(fileOf(from)).catch(ignoreMissing) : ownData(fileOf(from)))
        if (data === undefined) await remove(fileOf(to))
        else await replaceFile(fileOf(to), data)
        await remove(fileOf(from))
      }
      await settle(to, next => this.#change(to, next))
      return to
    })
  }

  /** Do something to a folder of notes, with none of them halfway through a change, or on its way there. */
  async alone<T>(run: () => Promise<T>): Promise<T> {
    const turn = Promise.all([this.#alone, ...this.#turns.values()]).then(run)
    this.#alone = turn.catch(() => {})
    return turn
  }

  async #turn<T>(notes: readonly string[], run: () => Promise<T>): Promise<T> {
    const turn = Promise.all([this.#alone, ...notes.map(note => this.#turns.get(note))]).then(run)
    const settled = turn.catch(() => {})
    for (const note of notes) this.#turns.set(note, settled)
    void settled.then(() => { for (const note of notes) if (this.#turns.get(note) === settled) this.#turns.delete(note) })
    return turn
  }
}

/**
 * Remembers of a thread that the user has seen all that was changed for it so far. It can stay open, like one an agent has
 * said no to, and what the user has said there since the last answer is still to be done.
 */
export function withAccepted(thread: KeptThread): KeptThread {
  const count = thread.messages.findLastIndex(({ by }) => by === 'agent') + 1
  return count === 0 ? thread : { ...thread, accepted: count }
}

/** How many messages of a thread come before what is still to be done or seen. */
export const acceptedUpTo = ({ accepted = 0 }: KeptThread): number => accepted

/** What the user does to a margin; seeing the changes of agents is up to the library, which knows the note. */
export function changeMargin(margin: KeptMargin, change: Exclude<MarginChange, { kind: 'accept' }>, now = Date.now()): { margin: KeptMargin; id?: string } {
  if (change.kind === 'link') {
    return {
      margin: {
        ...margin,
        ...change.session === undefined ? {} : { session: textOf(change.session) },
        ...change.source === undefined ? {} : { source: { session: textOf(change.source.session), title: textOf(change.source.title) } },
      },
    }
  }
  const { threads, id } = changeThreads(margin.threads, change, now)
  return { margin: { ...margin, threads, ...change.kind === 'sent' ? { session: change.session } : {} }, ...id === undefined ? {} : { id } }
}

/** Beside a note with a very long name there can be no hidden file, and then there is nothing to remove. */
async function remove(path: string): Promise<void> {
  await rm(path, { force: true }).catch((error: NodeJS.ErrnoException) => { if (error.code !== 'ENAMETOOLONG') throw error })
}

/** The margin in a file, or undefined when it is no JSON. */
function marginOf(text: string): KeptMargin | undefined {
  const value = parsed(text)
  if (value === undefined) return undefined
  const { threads: said, before, after, isOfComments, session, source } = (value ?? {}) as Partial<Record<keyof KeptMargin, unknown>>
  const from = (source ?? {}) as Partial<Record<'session' | 'title', unknown>>
  const threads = readThreads(said)
  // From an earlier version, with nobody having said a word about the note, it is not about comments. Otherwise nobody can tell.
  const isShown = isOfComments === true || threads.length > 0
  return {
    threads,
    ...typeof before === 'string' && isShown ? { before, ...typeof after === 'string' ? { after } : {}, ...isOfComments === true ? { isOfComments } : {} } : {},
    ...typeof session === 'string' ? { session } : {},
    ...typeof from.session === 'string' && typeof from.title === 'string' ? { source: { session: from.session, title: from.title } } : {},
  }
}
