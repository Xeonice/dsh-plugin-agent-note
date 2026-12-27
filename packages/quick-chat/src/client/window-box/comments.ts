/**
 * The comments that go with the next message from the box over the window: those the user sees beside a file while the box
 * is open. They are the box's to send as long as they are in it, and the column beside the file does not offer that too.
 */
import type { CommentsFace } from '../../../../md-comments/src/shared-with-plugins/client/file-comments.ts'
import { Store } from '../../../../md-comments/src/shared-with-plugins/client/store.ts'
import { reasonOf } from '../sending/failure.ts'
import { WordedError } from '../../shared-with-plugins/client/outgoing.ts'

export interface MarkdownFile {
  /** What dsh calls it in a tab. */
  readonly address: string
  readonly path: string
}

export interface GoingComments extends MarkdownFile {
  readonly count: number
}

export class CommentsInBox extends Store<GoingComments | undefined> {
  /** Undefined without the plugin for comments. */
  #face: CommentsFace | undefined
  /** Those on the screen. */
  readonly #files = new Set<MarkdownFile>()
  #isOpen = false
  /** The user does not want them in the box until it is opened anew. */
  #isLeftOut = false
  #isSending = false
  /** The message on its way has got there, with these in it. */
  #isGone = false
  /** The one whose comments are the box's to send, */
  #held: MarkdownFile | undefined
  /** until this is called. */
  #giveBack: (() => void) | undefined
  #stops: readonly (() => void)[] = []

  constructor() { super(undefined) }

  use(face: CommentsFace | undefined): void {
    this.#face = face
    this.#hold(undefined)
    this.#listen()
  }

  /** @returns what says that it is not on the screen any more. */
  show(file: MarkdownFile): () => void {
    this.#files.add(file)
    this.#listen()
    return () => {
      this.#files.delete(file)
      this.#listen()
    }
  }

  /** The box is there, or is not. */
  open(isOpen: boolean): void {
    if (this.#isOpen === isOpen) return
    this.#isOpen = isOpen
    this.#isLeftOut = false
    this.#look()
  }

  leaveOut(): void {
    this.#isLeftOut = true
    this.#look()
  }

  /** Until a message is there or has failed, nothing else keeps the user from sending the same beside the file. */
  send(isSending: boolean): void {
    if (this.#isSending === isSending) return
    this.#isSending = isSending
    this.#isGone = false
    this.#look()
  }

  /** Said when the agent gets no tools of plugins, as it cannot answer comments then. */
  withoutTools(): string | undefined { return this.getSnapshot() && this.#face?.withoutTools() }

  /** @param rest - what else is to be said. */
  async pack({ address }: MarkdownFile, rest: string): Promise<{ readonly text: string; readonly onSent: (session: string) => Promise<void> }> {
    const { text, onSent } = await this.#face!.pack(address, rest).catch(inTheirWords)
    return {
      text,
      onSent: (session) => {
        this.#isGone = true
        this.#look()
        return onSent(session).catch(inTheirWords)
      },
    }
  }

  /** Follow the files that matter by now. */
  #listen(): void {
    const files = new Set([...this.#files, ...this.#held === undefined ? [] : [this.#held]].map(({ address }) => address))
    for (const stop of this.#stops) stop()
    this.#stops = [...files].flatMap(address => this.#face?.of(address).subscribe(this.#look) ?? [])
    this.#look()
  }

  readonly #look = (): void => {
    if (!this.#isSending) this.#hold(this.#next())
    const file = this.#held
    const count = file === undefined || this.#isGone ? 0 : this.#countOf(file)
    const now = this.getSnapshot()
    if (count !== (now?.count ?? 0) || count > 0 && file?.address !== now?.address) this.set(count === 0 ? undefined : { ...file!, count })
  }

  #next(): MarkdownFile | undefined {
    if (!this.#isOpen || this.#isLeftOut) return undefined
    const held = this.#held
    const seen = [...this.#files].filter(file => this.#face?.of(file.address).getSnapshot()?.isShown === true && this.#countOf(file) > 0)
    // What the box has stays in it when the user looks at something else, but there is one place only to send from.
    if (held !== undefined && this.#countOf(held) > 0 && (seen.length === 0 || seen.some(({ address }) => address === held.address))) return held
    return seen[0]
  }

  #countOf({ address }: MarkdownFile): number { return this.#face?.of(address).getSnapshot()?.count ?? 0 }

  #hold(file: MarkdownFile | undefined): void {
    if (file?.address === this.#held?.address) return
    const giveBack = this.#giveBack
    // The file tells of being taken over at once, and this looks again then.
    this.#held = file
    this.#giveBack = file && this.#face?.takeOver(file.address)
    giveBack?.()
    this.#listen()
  }
}

/** What that plugin says about a failure is for the user as it is. */
function inTheirWords(cause: unknown): never { throw new WordedError(reasonOf(cause), { cause }) }
