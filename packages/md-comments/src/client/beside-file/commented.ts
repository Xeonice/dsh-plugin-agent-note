/**
 * A file whose comments are shown: what is known of them, and what the user is doing with them. The button and the column
 * are in two places of the page, and this is what both go by.
 */
import type { ResourceStatus } from '@deepseek-ai/dsh-client-resources/client'
import { parseFileAddress, sessionFileAddress } from '@deepseek-ai/dsh-util-workspace-path'
import type { FileChange, FileComments } from '../../both/contract.ts'
import { isUnsent, type SentUpTo, type Thread } from '../../shared-with-plugins/both/threads.ts'
import { SendError, newRequest, until, type Conversations, type RequestId, type Source } from '../sending/conversation.ts'
import { draftFrom, takesKeyboard, type Draft } from '../../shared-with-plugins/client/fields.ts'
import { partsOf, recall, remember } from '../../shared-with-plugins/client/stored.ts'
import { messageFor } from '../sending/file-message.ts'
import type { Translate } from '../locales.ts'
import { lastOf } from '../../shared-with-plugins/client/message.ts'
import { Store } from '../../shared-with-plugins/client/store.ts'

/** A file as a tab names it. */
export interface FileName {
  readonly session: string
  readonly path: string
}

export interface CommentsApi {
  read(file: FileName): Promise<FileComments>
  /** @returns the comments after the change, and the id of one that was added. */
  change(file: FileName, change: FileChange): Promise<FileComments & { readonly id?: string }>
}

/** How far the sending is. `cause` says why the last try has failed. */
export type SendState = { readonly isGoing: true } | { readonly isGoing: false; readonly cause: unknown }

/** What the user has beside the text. They find it again after a reload, and after they have quit dsh, as what they have written there is. */
interface Beside {
  readonly isOpen: boolean
  /** The comment they are about to make. */
  readonly draft: Draft | undefined
}

export interface FileState extends Beside {
  /** As the Host last reported them. Undefined until it has. */
  readonly now: FileComments | undefined
  /** Why the last look brought nothing. What was known before stays. */
  readonly failure: unknown
  readonly sending: SendState | undefined
  /** Somebody else sends them, so that this is not offered beside the text. */
  readonly isTaken: boolean
  /** Id of the comment that is to come into view, once the text is on the page. */
  readonly wanted: string | undefined
}

/** The text of a file on the page, for whoever sends the comments on it. */
export interface TextOnPage {
  /** What to call the file in a message. */
  readonly path: string
  /** What has to be done before, so that the agent finds in the file what the user sees. */
  readonly prepare: () => Promise<void>
}

/** What a file needs from the page around it. */
export interface Surroundings {
  readonly api: CommentsApi
  /** What dsh hears of a file, by its address. */
  readonly sourceOf: (address: string) => Source<{ readonly status: ResourceStatus; readonly value: unknown }>
  /** Whether the user has written something in the comment they are about to make on a file. */
  readonly isWriting: (address: string) => boolean
  /** How long to wait before what was sent is put down once more. */
  readonly retryMs?: number
}

const KEPT = 'md-comments.beside'
/** How often to put down what was sent. The agent has it by then, and would get it again. */
const MOST_TRIES = 3
const RETRY_MS = 700

/** Why the Host has no comments on a file, and never will: a note has its own, and what is outside the workspace is only looked at. */
const REFUSALS: readonly unknown[] = ['A_NOTE', 'OUTSIDE']

/** Whether a file can have comments, once that is known. */
export function takesComments({ now, failure }: Pick<FileState, 'now' | 'failure'>): boolean {
  return now !== undefined || failure !== undefined && !REFUSALS.includes((failure as { readonly code?: unknown } | null)?.code)
}

/** Those that can be sent. What a later version has written can only be looked at. */
export const unsentIn = (now: FileComments | undefined): readonly Thread[] => now === undefined || now.isNewer === true ? [] : now.threads.filter(isUnsent)

export class CommentedFile extends Store<FileState> {
  /** Stays when the text is gone from the page, as what the user has changed in it is still being saved then. */
  onPage: TextOnPage
  readonly #address: string
  readonly #name: FileName
  readonly #around: Surroundings
  readonly #kept: Map<string, Beside>
  /** Goes up with every answer and every change under way. What was asked before that may be older. */
  #turn = 0
  /** When the change was asked for that is shown. One from before it that is answered later does not take it back. */
  #changed = 0
  #holders = 0
  /** Changes the Host has not answered yet, by what they are. */
  readonly #underway = new Map<string, Promise<void>>()
  /** The version of the file for which the Host was asked last. */
  #version: string | undefined
  #watched: { readonly record: string; readonly stop: () => void } | undefined
  /** The last message of which nobody knows that it got there. */
  #attempt: { readonly session: string; readonly message: string; readonly request: RequestId } | undefined
  /** What is known to have got there, until that is put down. */
  readonly #unnoted = new Set<{ readonly session: string; threads: readonly SentUpTo[] }>()
  readonly #takers = new Set<object>()

  constructor(address: string, around: Surroundings, kept: Map<string, Beside>) {
    super({ now: undefined, failure: undefined, sending: undefined, isTaken: false, wanted: undefined, isOpen: false, draft: undefined, ...kept.get(address) })
    const file = parseFileAddress(address)
    this.#address = address
    this.#name = { session: file?.scope === 'session' ? file.sessionId : '', path: file?.path ?? '' }
    this.onPage = { path: this.#name.path, prepare: async () => {} }
    this.#around = around
    this.#kept = kept
  }

  /** Hear of what others do to the comments, until the returned function is called. */
  follow(): () => void {
    this.#holders += 1
    this.#watch()
    return () => {
      this.#holders -= 1
      if (this.#holders > 0) return
      this.#watched?.stop()
      this.#watched = undefined
      // By the time it is shown again, something may have been missed.
      this.#version = undefined
    }
  }

  /** The file has this version now, which is the time to ask: it may be another file, or one that was renamed. */
  look(version: string | undefined): void {
    if (version === this.#version) return
    this.#version = version
    // Without a file nothing is asked, but one that is back is another one, whatever its version.
    if (version !== undefined) void this.refresh()
  }

  /** Read the comments again. */
  readonly refresh = async (): Promise<void> => {
    const turn = this.#turn += 1
    try {
      const now = await this.#around.api.read(this.#name)
      if (this.#turn === turn) this.#adopt(now)
    } catch (failure: unknown) {
      if (this.#turn === turn) this.#put({ failure })
    }
  }

  /** The same once more while the first is on its way is somebody who presses again, as nothing has happened yet. It is done once. */
  change(change: FileChange): Promise<void> {
    const what = JSON.stringify(change)
    const asked = this.#underway.get(what) ?? this.#change(change).finally(() => { this.#underway.delete(what) })
    this.#underway.set(what, asked)
    return asked
  }

  async #change(change: FileChange): Promise<void> {
    const turn = this.#turn += 1
    try {
      const { id: _, ...now } = await this.#around.api.change(this.#name, change)
      const isLast = this.#turn === turn
      this.#turn += 1
      if (turn > this.#changed) {
        this.#changed = turn
        this.#adopt(now)
      }
      // What was asked meanwhile no longer counts, and may have known of something that this answer does not have.
      if (!isLast) void this.refresh()
    } catch (error: unknown) {
      void this.refresh()
      throw error
    }
  }

  open(): void {
    if (!this.getSnapshot().isOpen) this.#keep({ isOpen: true, draft: this.getSnapshot().draft })
  }

  /** Show a comment where it is in the text. @param id - undefined when that is done. */
  want(id: string | undefined): void {
    if (id !== undefined) this.open()
    this.#put({ wanted: id })
  }

  /** Open the column with its button, and go on there with the comment that was begun. */
  resume(): void {
    const { draft } = this.getSnapshot()
    this.#keep({ isOpen: true, draft: draft && { ...draft } })
  }

  /** A comment that was only begun with a click goes with the column. One with words in it is there when that is opened again. */
  close(): void {
    this.#keep({ isOpen: false, draft: this.#around.isWriting(this.#address) ? this.getSnapshot().draft : undefined })
  }

  /** @param draft - undefined when it is made, or not wanted any more. */
  draft(draft: Draft | undefined): void {
    this.#keep({ isOpen: this.getSnapshot().isOpen, draft })
  }

  /**
   * Begin a comment beside the text.
   * @returns false when the user is still writing another one. That is about its own passage, and goes on being that.
   */
  begin(draft: Draft): boolean {
    const { draft: before } = this.getSnapshot()
    const isFree = before === undefined || !this.#around.isWriting(this.#address)
    // Another object, also of the same draft, has the user go on in its field.
    this.#keep({ isOpen: true, draft: isFree ? draft : { ...before } })
    return isFree
  }

  /** Send what the user has said to a conversation, and put down that it has got it. How that goes is in the state. */
  async send(to: Pick<Conversations, 'send'>, session: string, t: Translate): Promise<void> {
    // Asked right now: a second press comes before the first one is drawn.
    if (this.getSnapshot().sending?.isGoing === true) return
    this.#put({ sending: { isGoing: true } })
    try {
      const threads = await this.#toSend()
      if (threads.length > 0) {
        const message = messageFor(this.onPage.path, threads, t)
        const before = this.#attempt?.session === session && this.#attempt.message === message ? this.#attempt : undefined
        const attempt = this.#attempt = before ?? { session, message, request: newRequest() }
        await to.send(session, message, attempt.request)
        // If the user says the same again after this, they want to say it once more.
        this.#attempt = undefined
        this.#unnoted.add({ session, threads: lastOf(threads) })
        await this.#putDown()
      }
      this.#put({ sending: undefined })
    } catch (cause: unknown) {
      this.#put({ sending: { isGoing: false, cause } })
    }
  }

  /** Somebody else sends them until the returned function is called. There can be several, and the last one gives it back. */
  takeOver(): () => void {
    const taker = {}
    this.#takers.add(taker)
    this.#put({ isTaken: true })
    return () => {
      this.#takers.delete(taker)
      this.#put({ isTaken: this.#takers.size > 0 })
    }
  }

  /**
   * What `send` sends, for somebody else to do that.
   * @param rest - what else is in their message.
   * @param without - the ids of those that stay here.
   */
  async pack(rest: string, t: Translate, without: readonly string[] = []): Promise<{ readonly text: string; readonly onSent: (session: string) => Promise<void> }> {
    // It may have been sent from here a moment ago, and that is not to be said twice.
    await until(this, ({ sending }) => sending?.isGoing !== true)
    this.#put({ sending: undefined })
    const threads = (await this.#toSend()).filter(({ id }) => !without.includes(id))
    if (threads.length === 0 && rest.trim() === '') throw new SendError('nothing')
    return {
      text: messageFor(this.onPage.path, threads, t, rest),
      onSent: async (session) => {
        if (threads.length === 0) return
        this.#unnoted.add({ session, threads: lastOf(threads) })
        try {
          await this.#putDown()
        } catch (cause: unknown) {
          // Where they are sent from next may be here again.
          this.#put({ sending: { isGoing: false, cause } })
          throw cause
        }
      },
    }
  }

  /** What no conversation has got, once the file says what the user sees. */
  async #toSend(): Promise<readonly Thread[]> {
    await this.onPage.prepare().catch((cause: unknown) => { throw new SendError('unsaved', { cause }) })
    // Without the text on the page, nobody has told this what others did to them since.
    if (this.#holders === 0) await this.refresh()
    // What the last message has said already is not said again, whatever has come to it since.
    await this.#putDown()
    return unsentIn(this.getSnapshot().now)
  }

  async #putDown(): Promise<void> {
    for (const sent of this.#unnoted) {
      for (let tries = 1; this.#unnoted.has(sent); tries += 1) {
        try {
          await this.change({ kind: 'sent', session: sent.session, threads: sent.threads })
          this.#unnoted.delete(sent)
        } catch (cause: unknown) {
          if (tries === MOST_TRIES) throw new SendError('unnoted', { cause })
          await new Promise((resolve) => { setTimeout(resolve, this.#around.retryMs ?? RETRY_MS) })
        }
      }
    }
  }

  #adopt(news: FileComments): void {
    const { now: before, sending } = this.getSnapshot()
    // When nothing is new it stays the same object, so that nobody sees a reason in it to tell the Host something again.
    const now = before !== undefined && JSON.stringify(news) === JSON.stringify(before) ? before : news
    const unsent = new Set(now.threads.filter(isUnsent).map(({ id }) => id))
    // Somebody has put it down after all, though that was not heard, or an agent has answered.
    for (const sent of this.#unnoted) {
      sent.threads = sent.threads.filter(({ id }) => unsent.has(id))
      if (sent.threads.length === 0) this.#unnoted.delete(sent)
    }
    // Why something could not be sent says nothing about what the user will want to send next.
    this.#put({ now, failure: undefined, ...sending?.isGoing === false && unsent.size === 0 ? { sending: undefined } : {} })
    this.#watch()
  }

  /** Where the comments are kept is only known from the Host. dsh says when something is written there, also of a file that is still to come. */
  #watch(): void {
    const record = this.getSnapshot().now?.record
    if (this.#holders === 0 || record === undefined || record === this.#watched?.record) return
    this.#watched?.stop()
    const source = this.#around.sourceOf(sessionFileAddress(this.#name.session, record))
    let last: unknown
    const hear = (): void => {
      const { status, value } = source.getSnapshot()
      if (status !== 'live' && status !== 'failed') return
      const version = status === 'live' ? (value as { readonly version?: unknown } | undefined)?.version : null
      // After a lost connection dsh says the same once more, which is the time to repeat a look that failed.
      if (version === last && this.getSnapshot().failure === undefined) return
      last = version
      void this.refresh()
    }
    this.#watched = { record, stop: source.subscribe(hear) }
    hear()
  }

  #keep(beside: Beside): void {
    if (beside.isOpen || beside.draft !== undefined) this.#kept.set(this.#address, beside)
    else this.#kept.delete(this.#address)
    remember(KEPT, this.#kept, true)
    this.#put(beside)
  }

  #put(state: Partial<FileState>): void {
    this.set({ ...this.getSnapshot(), ...state })
  }
}

function besideFrom(value: unknown): Beside | undefined {
  const { isOpen, draft } = partsOf(value)
  return typeof isOpen === 'boolean' ? { isOpen, draft: draftFrom(draft) } : undefined
}

/** The files the page has shown, by their address. One that is shown again goes on where it was. */
export class CommentedFiles {
  readonly #files = new Map<string, CommentedFile>()
  readonly #kept = new Map(recall(KEPT, besideFrom, true))
  readonly #around: Surroundings

  constructor(around: Surroundings) {
    this.#around = around
    // The user has asked for these before that.
    for (const { draft } of this.#kept.values()) takesKeyboard(draft)
  }

  readonly at = (address: string): CommentedFile => {
    const file = this.#files.get(address) ?? new CommentedFile(address, this.#around, this.#kept)
    this.#files.set(address, file)
    return file
  }
}
