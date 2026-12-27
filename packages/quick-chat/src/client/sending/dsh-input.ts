/**
 * dsh's own message field, as far as the box uses it: what the user writes in it goes to a conversation the way the box
 * sends things, with all that is attached to that. The field belongs to a conversation, and is there while that is on the page.
 */
import type { DraftReference, DraftSnapshot, SessionInput } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { InputTriggers } from './conversations.ts'
import type { Written } from '../../shared-with-plugins/client/written.ts'

/** What comes of a line that begins with a `/`: dsh has done it, or it is a command for the agent, or only text. */
export type Command = 'done' | 'forAgent' | undefined

export class DshInput {
  readonly #input: SessionInput
  /** What brings `@` and `/` to the field. Undefined while this dsh does not have that. */
  readonly #triggers: InputTriggers | undefined

  constructor(input: SessionInput, triggers: InputTriggers | undefined) {
    this.#input = input
    this.#triggers = triggers
  }

  get #state(): ReturnType<SessionInput['state']['getSnapshot']> { return this.#input.state.getSnapshot() }

  /** All that is in it, to be put back as it was. */
  get draft(): DraftSnapshot {
    const { draft, occurrences } = this.#state
    // It is there, and its type does not say so. Without it, only quotes and the name of a command would be plain text.
    return (this.#input as { readonly draftSnapshot?: DraftSnapshot }).draftSnapshot ?? { text: draft, references: occurrences.map(({ occurrenceId: _, ...reference }) => reference) }
  }

  get written(): Written {
    const { text, references } = this.draft
    return { text, references }
  }

  /** Put something else in its place. */
  put(draft: Written | DraftSnapshot): void {
    // It takes all of a draft too, which its type does not say either.
    (this.#input as { setDraft(draft: string | DraftSnapshot): void }).setDraft(draft.references.length === 0 && !('command' in draft) && !('quotes' in draft) ? draft.text : draft as DraftSnapshot)
  }

  /** Add something behind what is there, on a line of its own. */
  append({ text, references }: Written): void {
    if (text.trim() === '') return
    const { draft } = this
    const before = draft.text.trim() === '' ? '' : `${draft.text.trimEnd()}\n`
    const moved = references.map((reference): DraftReference => ({ ...reference as DraftReference, offset: reference.offset + before.length }))
    this.put({ ...draft, text: before + text, references: [...before === '' ? [] : draft.references, ...moved] })
  }

  readonly subscribe = (listener: () => void): (() => void) => this.#input.state.subscribe(listener)

  /** Whether dsh is at work on what was in it. */
  get isBusy(): boolean { return !['plain', 'claimed'].includes(this.#state.phase) }

  focus(): void { this.#input.focus() }

  /** Files the user has pasted while the focus was nowhere go to the field dsh has seen last, past the box. */
  get attached(): readonly string[] { return this.#state.attachmentIds }

  /** Enter is for the list of files or commands while that is open. @returns whether it was. */
  takesEnter(): boolean { return this.#triggers !== undefined && this.#triggers.arbitrate('enter', false) !== 'pass' }

  /** What the user has written, as an agent gets it: what stands for a file there says where that is. */
  async say({ text, references }: Written): Promise<string> {
    const signal = new AbortController().signal
    const said = await Promise.all(references.map(({ source, ref, clipboardText }) => this.#triggers?.serializeReference(source, ref, signal) ?? clipboardText))
    let [whole, from] = ['', 0]
    for (const [at, { offset, length }] of references.entries()) {
      whole += text.slice(from, offset) + said[at]!
      from = offset + length
    }
    return whole + text.slice(from)
  }

  /** Whether dsh has to be asked what the user means. */
  get mayBeCommand(): boolean { return this.#state.phase === 'claimed' || this.#state.draft.trimStart().startsWith('/') }

  /**
   * Have dsh look at what the user sends, as it does itself. It does what it can do on its own, like showing a list of models.
   * Without anything that knows commands, a line is only text.
   */
  async command(): Promise<Command> {
    const { phase, draft } = this.#state
    if (phase === 'claimed') return 'forAgent'
    const line = draft.trim()
    if (!line.startsWith('/') || this.#triggers === undefined) return undefined
    const outcome = await this.#triggers.adjudicate(line, new AbortController().signal, { attachments: 0 })
    return outcome === undefined ? undefined : typeof outcome === 'object' && 'claim' in outcome ? 'forAgent' : 'done'
  }

  /** Have dsh run the command that is in it. @returns whether it did. Why not, it says itself. */
  run(): Promise<boolean> {
    this.#input.submit()
    return new Promise((resolve) => {
      const look = (): void => {
        if (this.isBusy) return
        stop()
        resolve(this.#state.phase === 'plain' && this.#state.draft.trim() === '')
      }
      const stop = this.#input.state.subscribe(look)
      look()
    })
  }
}
