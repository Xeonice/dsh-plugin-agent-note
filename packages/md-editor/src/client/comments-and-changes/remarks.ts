/**
 * What a plugin has to say about one open document and shows in its text: comments, and what others have changed in it.
 * The plugin shows the same beside the text, so this belongs to neither, and tells both what the other one did.
 */
import type { ReactNode } from 'react'
import { Extension, type AnyExtension, type Editor } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'
import { keydownHandler } from '@tiptap/pm/keymap'
import { Plugin, type EditorState, type Transaction } from '@tiptap/pm/state'
import { activateChange, changeAt, changes, changesIn, documentWithout, isBeside, revertChanges, setBefore, standingAfter, withoutChanges, type TextChange } from './changes.ts'
import {
  anchorOf, comments, commentsAt, commentsIn, inPlaceOf, outdatedComments, placeComments, selectedIn, setActiveComment, setComments, type Comment, type PlacedComment,
} from './comments.ts'
import { MarkdownDoc } from '../markdown/markdown.ts'
import type { Anchor } from '../../shared-with-plugins/both/passages.ts'

/** Something to do with selected text, offered beside it. */
export interface SelectionAction {
  readonly id: string
  /** In the language of the moment. */
  readonly label: () => string
  readonly icon: ReactNode
  /** As Tiptap writes it, such as `Mod-Alt-m`. */
  readonly shortcut?: string
  /** Lower ones come first, and without it this is 0. Those with the same are in the order they were offered in. */
  readonly order?: number
  readonly run: (passage: Anchor) => void
}

export interface RemarksState {
  /** Where the comments are in the text, in the order they were given in. */
  readonly placed: readonly PlacedComment[]
  /** What others have changed, from the start of the text to its end. */
  readonly changes: readonly TextChange[]
  /** Each time the user has put back what others had changed, in that order. An undo takes one out, and a redo brings it back. */
  readonly reverts: readonly string[]
  /** The comment or the change the user is looking at. */
  readonly active: string | undefined
  /** How often the user has clicked on one in the text, also on the one they are looking at. */
  readonly pointed: number
}

const NONE: RemarksState = { placed: [], changes: [], reverts: [], active: undefined, pointed: 0 }

export class Remarks {
  #actions: readonly SelectionAction[]
  #editor: Editor | undefined
  #comments: readonly Comment[] = []
  #before: string | undefined
  /** The same, read for the editor. */
  #original: MarkdownDoc | undefined
  /** The document that was compared with it last. */
  #compared: Node | undefined
  /** Whether the user has left the changes of others alone since, or taken some back, and nobody else has written anything. */
  #isKnown = false
  /** Comments on text that others have removed, with the change that did it. */
  #removed: ReadonlyMap<string, string> = new Map()
  #state = NONE
  readonly #listeners = new Set<() => void>()

  constructor(actions: readonly SelectionAction[] = []) { this.#actions = actions }

  /** What is offered for selected text now. */
  readonly offered = (): readonly SelectionAction[] => this.#actions

  /** Offer something more, until the returned function is called. */
  offer(...actions: readonly SelectionAction[]): () => void {
    this.#actions = [...this.#actions, ...actions].toSorted((one, other) => (one.order ?? 0) - (other.order ?? 0))
    this.#tell()
    return () => {
      this.#actions = this.#actions.filter(action => !actions.includes(action))
      this.#tell()
    }
  }

  readonly getSnapshot = (): RemarksState => this.#state

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => { this.#listeners.delete(listener) }
  }

  /** Show these comments and no others. */
  comment(comments: readonly Comment[]): void {
    this.#comments = comments
    if (this.#editor === undefined) return
    setComments(this.#editor, comments)
    this.#locate(this.#editor)
  }

  /** Show how the text differs from what it was before others changed it; without that, show nothing of the kind. */
  compare(before: string | undefined): void {
    // An undo may have brought back what others wrote, or the user has made a list of it, and `before` is the same.
    if (before !== this.#before || before !== undefined && this.#editor?.state.doc !== this.#compared) {
      if (before !== this.#before) this.#original = undefined
      this.#before = before
      this.recompare()
    }
    this.#isKnown = true
  }

  /** What the document was before others changed it, when it is shown how it differs from that. */
  get original(): MarkdownDoc | undefined { return this.#original }

  /** The text has changed from outside. */
  recompare(): void {
    // What it was before that is another text now, which is still to be heard.
    this.#isKnown = false
    if (this.#editor === undefined) return
    if (this.#before !== undefined) this.#original ??= new MarkdownDoc(this.#before, this.#editor.schema)
    this.#compared = this.#editor.state.doc
    setBefore(this.#editor, this.#original?.doc)
    this.#locate(this.#editor)
  }

  /** Others may have written the text of a comment anew, or removed it. Then the comment is where that was. */
  #locate(editor: Editor): void {
    const { doc } = editor.state
    const lost = commentsIn(editor.state).filter(comment => !('from' in comment)).map(({ id }) => id)
    const without = lost.length === 0 ? undefined : withoutChanges(editor.state)
    const places = new Map(without === undefined ? [] : this.#comments.flatMap(({ id, anchor }) => {
      const place = lost.includes(id) ? inPlaceOf(anchor, without, doc) : undefined
      return place === undefined ? [] : [[id, place] as const]
    }))
    placeComments(editor, new Map([...places].filter(([, { isAlike }]) => isAlike)))
    const left = new Set(commentsIn(editor.state).filter(comment => !('from' in comment)).map(({ id }) => id))
    this.#removed = new Map([...places].flatMap(([id, { from, to }]) => {
      const change = left.has(id) ? changesIn(editor.state).find(change => change.from <= to && change.to >= from) : undefined
      return change === undefined ? [] : [[id, change.id] as const]
    }))
    this.#look(editor)
  }

  /** What there is to see in the document now. @param tr - what has just been done to it, if anything. */
  #look({ state }: Editor, tr?: Transaction): void {
    const changes = changesIn(state)
    let placed = commentsIn(state)
    if (this.#removed.size > 0) {
      const now = placed.map((comment, at): PlacedComment => {
        const change = 'from' in comment ? undefined : changes.find(({ id }) => id === this.#removed.get(comment.id))
        const was = this.#state.placed[at]
        return change === undefined ? comment
          : was !== undefined && was.id === comment.id && 'from' in was && was.from === change.from && was.to === change.to ? was
          : { id: comment.id, state: 'changed', from: change.from, to: change.to }
      })
      placed = now.length === this.#state.placed.length && now.every((comment, at) => comment === this.#state.placed[at]) ? this.#state.placed : now
    }
    const reverts = tr === undefined ? this.#state.reverts : standingAfter(tr, this.#state.reverts)
    if (placed !== this.#state.placed || changes !== this.#state.changes || reverts !== this.#state.reverts) this.#set({ ...this.#state, placed, changes, reverts })
  }

  /** @param isShown - bring its place into view. */
  activate(id: string | undefined, isShown = false): void {
    const editor = this.#editor
    if (editor === undefined) return
    const { placed, changes } = this.#state
    this.#set({ ...this.#state, active: id })
    setActiveComment(editor, placed.some(comment => comment.id === id) ? id : undefined)
    // Of a comment on text that is not there any more, the change that took it away is what can be seen.
    const change = id === undefined ? undefined : this.#removed.get(id) ?? id
    activateChange(editor, changes.some(({ id }) => id === change) ? change : undefined)
    if (isShown && id !== undefined) this.elementOf(id)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }

  /** What is drawn at the place of a comment or of a change. */
  elementOf(id: string): Element | undefined {
    const { placed, changes } = this.#state
    const place = [...placed, ...changes].find(item => item.id === id)
    if (this.#editor === undefined || place === undefined || !('from' in place)) return undefined
    const { view } = this.#editor
    const drawn = view.dom.querySelector(`[data-comments~="${CSS.escape(id)}"], [data-change="${CSS.escape(this.#removed.get(id) ?? id)}"]`)
    // Between two blocks, the document itself only knows what they are both in.
    const { node } = view.domAtPos(place.from, 1)
    return drawn ?? (node instanceof Element ? node : node.parentElement) ?? undefined
  }

  /** The user has clicked into the text. */
  point(position: number): void {
    const { state } = this.#editor!
    const id = commentsAt(state, position)[0] ?? changeAt(state, position)?.id
    if (id !== this.#state.active) this.activate(id)
    if (id !== undefined) this.#set({ ...this.#state, pointed: this.#state.pointed + 1 })
  }

  /** Put back what the text said before these changes of others, or before all of them. The user can undo that. */
  revert(ids?: readonly string[]): void {
    if (this.#editor !== undefined) revertChanges(this.#editor, ids)
  }

  /**
   * What the text would say without these changes of others. They stay as they are.
   * @param text - what it says now. All else stays as it is written there.
   */
  textWithout(ids: readonly string[], text: string): string {
    return this.#editor === undefined ? text : new MarkdownDoc(text, this.#editor.schema).save(documentWithout(this.#editor.state, ids))
  }

  /**
   * What the text would say had others not changed it, with all that the user has written since it was compared. It is the
   * text itself when they have not.
   * @param text - what it says now.
   * @returns undefined when nobody can tell, as with what the user has written into a change of others, or when it is not compared.
   */
  beforeNow(text: string): string | undefined {
    if (this.#editor === undefined || !this.#isKnown || this.textWithout([], text) !== text) return undefined
    return this.#before === undefined ? text : this.#original?.save(documentWithout(this.#editor.state, this.#state.changes.map(({ id }) => id)))
  }

  /** Comments that are easier to find by what the text says now. */
  outdated(): Comment[] {
    return this.#editor === undefined ? [] : outdatedComments(this.#editor.state)
  }

  /** Show all of it in an editor, until the returned function is called. */
  attach(editor: Editor): () => void {
    this.#editor = editor
    // Another editor has a schema of its own.
    this.#original = undefined
    const look = ({ transaction, appendedTransactions }: { transaction: Transaction; appendedTransactions: readonly Transaction[] }): void => {
      this.#isKnown &&= isBeside([transaction, ...appendedTransactions], this.#state.changes)
      this.#look(editor, transaction)
    }
    editor.on('transaction', look)
    setComments(editor, this.#comments)
    this.recompare()
    return () => {
      editor.off('transaction', look)
      if (this.#editor === editor) this.#editor = undefined
    }
  }

  #set(state: RemarksState): void {
    this.#state = state
    this.#tell()
  }

  #tell(): void {
    for (const listener of [...this.#listeners]) listener()
  }
}

/** The keys of what is offered for selected text. With nothing selected they are left to others. */
export function shortcutsOf(remarks: Remarks): Record<string, (state: Pick<EditorState, 'doc' | 'selection'>) => boolean> {
  return Object.fromEntries(remarks.offered().flatMap(({ shortcut, run }) => shortcut === undefined ? [] : [[shortcut, ({ doc, selection }) => {
    const passage = anchorOf(doc, selectedIn(selection))
    if (passage !== undefined) run(passage)
    return passage !== undefined
  }]]))
}

/** What an editor needs to show them. */
export function remarksIn(remarks: Remarks): AnyExtension[] {
  return [comments, changes, Extension.create({
    name: 'remarks',
    addProseMirrorPlugins: () => [new Plugin({
      props: {
        handleClick: (_view, position) => { remarks.point(position); return false },
        // What is offered can change while the text is open.
        handleKeyDown: (view, event) => keydownHandler(shortcutsOf(remarks))(view, event),
      },
    })],
  })]
}
