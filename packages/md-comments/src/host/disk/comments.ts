/**
 * The comments on files: reads them, changes them, and has them follow their files. Whatever changes something reads it
 * again first and is alone meanwhile, in this process and among all others, so that nobody's comment is lost to
 * somebody else's. The lock is on what is known of the files, and not in the user's folders.
 */
import { existsSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { withFileLock } from '@deepseek-ai/dsh-atomic-write'
import { isInside } from '../../../../md-editor/src/shared-with-plugins/host/find.ts'
import { Refusal } from '../../../../md-editor/src/shared-with-plugins/host/http.ts'
import { isNote } from '../files.ts'
import { attach, bring, findStray, nextStep, refuse, take } from './follow.ts'
import { Memory, numberOf } from './memory.ts'
import { hasRecord, readRecord, recordOf, writeRecord, type Kept } from './record.ts'
import type { FileChange, FileComments } from '../../both/contract.ts'
import { answerThread, changeThreads, type Answer } from '../../shared-with-plugins/host/thread-changes.ts'
import type { Message, Thread } from '../../shared-with-plugins/both/threads.ts'

/** Others only keep the lock while they write a few small files. */
const LONGEST_WAIT_MS = 5_000

export class Comments {
  readonly #index: string
  readonly #warn: (error: unknown) => void
  #last: Promise<unknown> = Promise.resolve()

  /** @param index - path of the file for what is known of the others. */
  constructor(index: string, warn: (error: unknown) => void) {
    this.#index = index
    this.#warn = warn
  }

  /** @param file - an existing Markdown file in the workspace `root`, without links and no note, here and below. */
  async read(file: string, root: string): Promise<FileComments> {
    return this.#inTurn(async () => {
      // Comments that are beside the file can be read all the same.
      await this.#follow(file).catch(this.#warn)
      return this.#view(file, root)
    })
  }

  async change(file: string, root: string, change: FileChange): Promise<FileComments & { readonly id?: string }> {
    return this.#inTurn(async () => {
      const id = await this.#alone(async (memory) => {
        await this.#settle(memory, file)
        if (change.kind !== 'attach' && change.kind !== 'refuse') return this.#change(memory, file, threads => changeThreads(threads, change))
        await changeable(file)
        await (change.kind === 'attach' ? attach : refuse)(memory, file, change.from, root)
        return undefined
      })
      return { ...await this.#view(file, root), ...id === undefined ? {} : { id } }
    })
  }

  /**
   * An agent answers a comment.
   * @param seen - what it has read of it.
   * @returns the comments on the file after that.
   */
  async answer(file: string, id: string, answer: Answer, seen: readonly Message[]): Promise<readonly Thread[]> {
    return this.#inTurn(async () => {
      await this.#alone(async (memory) => {
        await this.#settle(memory, file)
        await this.#change(memory, file, threads => ({ threads: answerThread(threads, id, answer, seen) }))
      })
      return (await readRecord(file)).threads
    })
  }

  /**
   * A file tool of an agent has something to do with a file. Nobody waits for what this does.
   * @param root - of the workspace the agent works in, here and below. Neither has to be looked up yet.
   * @param number - of the file at this moment. The tool, or whatever comes next, may give it another one or another name.
   */
  look(file: string, root: Promise<string | undefined>, number: Promise<string | undefined>): void {
    this.#later(async () => { if (await isOurs(file, await root)) await this.#follow(file, await number) })
  }

  /**
   * A file tool of an agent has put a file elsewhere. It is a new file for the disk, so only the tool knows. By the time
   * this gets to it, either path may have another file, as one patch can have two files trade their names.
   * @param number - of the file where it is now.
   */
  moved(from: string, to: string, root: Promise<string | undefined>, number: Promise<string | undefined>): void {
    const then = Date.now()
    this.#later(async () => {
      if (!await isOurs(from, await root) || !await isOurs(to, await root) || !hasRecord(from) || !existsSync(dirname(to))) return
      await this.#alone(async (memory) => {
        const [kept, own] = [await readRecord(from), await readRecord(to)]
        if (kept.threads.length === 0 || kept.isNewer || own.isNewer) return
        const isNext = existsSync(from)
        await bring(memory, to, from, ({ messages }) => !isNext || messages[0]!.at <= then)
        memory.see(to, await number, (await readRecord(to)).threads)
      })
    })
  }

  async #view(file: string, root: string): Promise<FileComments> {
    const { threads, isNewer } = await readRecord(file)
    const record = recordOf(file)
    if (isNewer) return { threads, record, isNewer }
    const stray = await findStray(await Memory.read(this.#index), file, root).catch(this.#warn)
    return { threads, record, ...stray === undefined ? {} : { stray } }
  }

  async #change(memory: Memory, file: string, next: (threads: readonly Thread[]) => ReturnType<typeof changeThreads>): Promise<string | undefined> {
    const kept = await changeable(file)
    const { threads, id } = next(kept.threads)
    if (threads.length !== kept.threads.length || threads.some((thread, index) => thread !== kept.threads[index])) await writeRecord(file, kept, threads)
    if (threads.length === 0) memory.forget(file)
    else memory.see(file, await numberOf(file), threads)
    return id
  }

  /** Have the comments on a file beside it. Mostly they are, and then nothing is locked for it. */
  async #follow(file: string, number?: string): Promise<void> {
    if (await nextStep(await Memory.read(this.#index), { file, number: number ?? await numberOf(file) }) === undefined) return
    await this.#alone(async memory => this.#settle(memory, file, number))
  }

  async #settle(memory: Memory, file: string, before?: string): Promise<void> {
    const seen = { file, number: before ?? await numberOf(file) }
    const step = await nextStep(memory, seen)
    if (step !== undefined) await take(step, memory, seen)
  }

  /** One after the other, in the order in which they were asked for. */
  async #inTurn<T>(run: () => Promise<T>): Promise<T> {
    const turn = this.#last.then(run)
    this.#last = turn.catch(() => {})
    return turn
  }

  #later(run: () => Promise<void>): void {
    void this.#inTurn(run).catch(this.#warn)
  }

  async #alone<T>(run: (memory: Memory) => Promise<T>): Promise<T> {
    const change = async (): Promise<T> => {
      const memory = await Memory.read(this.#index)
      const result = await run(memory)
      // The change is made. Not knowing the file later only means to ask the user then.
      await memory.write(this.#index).catch(this.#warn)
      return result
    }
    let isAlone = false
    try {
      await mkdir(dirname(this.#index), { recursive: true })
      return await withFileLock(this.#index, async () => {
        isAlone = true
        return change()
      }, { waitMs: LONGEST_WAIT_MS })
    } catch (error: unknown) {
      if (isAlone || (error as { code?: unknown }).code === 'FILE_LOCK_TIMEOUT') throw error
      // Nothing can be kept there, not even a lock. Comments beside a file work without.
      this.#warn(error)
      return change()
    }
  }
}

/** What is kept beside a file that is to be changed. */
async function changeable(file: string): Promise<Kept> {
  const kept = await readRecord(file)
  if (kept.isNewer) throw new Refusal(409, 'NEWER_FORM', 'a newer version of this plugin has written these comments, so this one can only show them')
  return kept
}

/** Whether a file that a tool has touched is one that can have comments. */
async function isOurs(file: string, root: string | undefined): Promise<boolean> {
  return root !== undefined && isInside(root, file) && !await isNote(file, root)
}
