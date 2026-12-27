/** The Markdown of an open document. What its user has not edited stays as it was written, also when they go back to what there was. */
import type { Node, Schema } from '@tiptap/pm/model'
import { MarkdownDoc } from '../markdown/markdown.ts'

export class LoadedText {
  /** What is not edited is written like this one. */
  #markdown: MarkdownDoc
  /** Others that the user can get back to. */
  #others: readonly MarkdownDoc[] = []
  #text: string

  constructor(text: string, schema: Schema) {
    this.#markdown = new MarkdownDoc(text, schema)
    this.#text = text
  }

  /** What was loaded. */
  get doc(): Node { return this.#markdown.doc }

  /** What the document says, as far as this has been told. */
  get text(): string { return this.#text }

  /**
   * The document is this one now.
   * @param original - what it was before others changed it, when that is known.
   * @returns its text.
   */
  edit(doc: Node, original?: MarkdownDoc): string {
    // Without what others changed, the text is what it was, to the letter. An undo of that brings theirs back in the same way.
    const source = [this.#markdown, ...this.#others, original].find(source => source?.isIn(doc)) ?? this.#markdown
    if (source !== this.#markdown) {
      // An undo goes back to what the user has made of it, and may go on to what was loaded.
      const last = this.#text === this.#markdown.text ? this.#markdown : new MarkdownDoc(this.#text, doc.type.schema)
      this.#others = [...new Set([last, this.#markdown, ...this.#others])].filter(other => other !== source)
      this.#markdown = source
    }
    this.#text = source.save(doc)
    return this.#text
  }
}
