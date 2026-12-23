/** What a note may contain, as Tiptap extensions, with the gaps in Tiptap's own Markdown output closed. */
import { Node, markInputRule, mergeAttributes, type AnyExtension, type MarkdownParseHelpers, type MarkdownToken, type JSONContent } from '@tiptap/core'
import Image from '@tiptap/extension-image'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import { Markdown } from '@tiptap/markdown'
import type { MarkType } from '@tiptap/pm/model'
import StarterKit from '@tiptap/starter-kit'

/** Markdown the editor has no rich form for, such as frontmatter and raw HTML: shown and edited as it is written. */
export const SOURCE = 'markdownSource'

const MarkdownSource = Node.create({
  name: SOURCE,
  group: 'block',
  content: 'text*',
  marks: '',
  code: true,
  defining: true,
  parseHTML: () => [{ tag: 'pre[data-markdown-source]', preserveWhitespace: 'full' }],
  renderHTML: ({ HTMLAttributes }) => ['pre', mergeAttributes(HTMLAttributes, { 'data-markdown-source': '' }), 0],
  renderMarkdown: node => textOf(node),
})

/** `[^1]`. Without this, `[^1]: text` makes it a link to "text", and saving would write it as one. */
const FootnoteReference = Node.create({
  name: 'footnoteReference',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes: () => ({ label: { default: '' } }),
  parseHTML: () => [{ tag: 'sup[data-footnote]', getAttrs: element => ({ label: element.getAttribute('data-footnote') }) }],
  renderHTML: ({ node }) => ['sup', { 'data-footnote': node.attrs.label as string }, node.attrs.label as string],
  markdownTokenizer: {
    name: 'footnoteReference',
    level: 'inline',
    start: source => source.indexOf('[^'),
    tokenize: (source) => {
      const match = /^\[\^([^\]\s]+)\](?!\()/.exec(source)
      return match === null ? undefined : { type: 'footnoteReference', raw: match[0], label: match[1] }
    },
  },
  parseMarkdown: token => ({ type: 'footnoteReference', attrs: { label: token.label as string } }),
  renderMarkdown: node => `[^${node.attrs?.label as string}]`,
})

/**
 * `<https://a.b/c_d>`, only for writing: Tiptap writes a link's text apart from its address, and escapes it,
 * so the one form in which nothing can be escaped needs a node of its own.
 */
export const BareAddress = Node.create({
  name: 'bareAddress',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes: () => ({ href: { default: '' } }),
  renderMarkdown: node => `<${node.attrs?.href as string}>`,
})

const starterKit = StarterKit.configure({
  // Not Markdown.
  underline: false,
  link: { openOnClick: false, autolink: false, defaultProtocol: 'https' },
})

/**
 * What typing the closing sign of a mark turns into it. Tiptap wants a space before the opening sign, which
 * Chinese text does not have, so here only a letter or digit of a spaced script keeps the signs as they are.
 */
const TYPED_MARKS: Partial<Record<string, readonly RegExp[]>> = {
  bold: [/(?<![\w*\\])\*\*(?![\s*])([^*]*[^*\s])\*\*$/, /(?<![\p{L}\p{N}_\\])__(?![\s_])([^_]*[^_\s])__$/u],
  italic: [/(?<![\w*\\])\*(?![\s*])([^*]*[^*\s])\*$/, /(?<![\p{L}\p{N}_\\])_(?![\s_])([^_]*[^_\s])_$/u],
  strike: [/(?<![\w~\\])~~(?![\s~])([^~]*[^~\s])~~$/],
}

/** StarterKit bundles its extensions, so the ones that need a change are replaced one by one. */
const kit = starterKit.extend({
  addExtensions() {
    return (this.parent?.() ?? []).map((extension: AnyExtension) => {
      switch (extension.name) {
        case 'bold':
        case 'italic':
        case 'strike':
          return extension.extend({
            addInputRules() { return TYPED_MARKS[extension.name]!.map(find => markInputRule({ find, type: this.type as unknown as MarkType })) },
          })
        case 'hardBreak':
          return extension.extend({
            // The only line break a table cell can have.
            markdownTokenizer: {
              name: 'br',
              level: 'inline',
              start: (source: string) => source.search(/<br\s*\/?>/i),
              tokenize: (source: string) => {
                const match = /^<br\s*\/?>/i.exec(source)
                return match === null ? undefined : { type: 'br', raw: match[0] }
              },
            },
          })
        case 'codeBlock':
          return extension.extend({
            // A fixed ``` fence would end at the first ``` inside the code.
            renderMarkdown: (node: JSONContent) => {
              const code = textOf(node)
              const longest = Math.max(2, ...[...code.matchAll(/^ *(`{3,})/gm)].map(match => match[1]!.length))
              const fence = '`'.repeat(longest + 1)
              return `${fence}${(node.attrs?.language as string | null) ?? ''}\n${code}\n${fence}`
            },
          })
        case 'paragraph':
          return extension.extend({
            // Tiptap lifts a picture out of its paragraph, but pictures are inline here, as they are in Markdown.
            parseMarkdown(token, helpers) {
              return token.tokens?.length === 1 && token.tokens[0]?.type === 'image'
                ? helpers.createNode('paragraph', undefined, helpers.parseInline(token.tokens))
                : this.parent?.(token, helpers) ?? []
            },
            // Text that only looks like a heading, list or quote must not become one when the note is opened again.
            renderMarkdown(node, helpers, context) {
              return (this.parent?.(node, helpers, context) as string)
                .replace(/^( *)(#{1,6}(?=\s|$)|[-+](?=\s|$)|-{3,} *$|=+ *$|&gt;)/gm, '$1\\$2')
                .replace(/^( *\d{1,9})([.)](?=\s|$))/gm, '$1\\$2')
                .replaceAll('\\&gt;', '\\>')
            },
          })
        case 'code':
          // Tiptap lets nothing else mark code, but `**`a.ts`**` and links to code are everyday Markdown. In Markdown
          // nothing inside code is a sign, so it is the innermost mark.
          return extension.extend({ excludes: '', priority: 50 })
        case 'orderedList':
          // Tiptap reads these lists itself and leaves a space too many before what an item holds. The parser
          // underneath, which reads the other lists, gets it right.
          return extension.extend({
            markdownTokenizer: { name: 'orderedList', level: 'block', start: () => -1, tokenize: () => undefined },
            parseMarkdown: (token: MarkdownToken, helpers: MarkdownParseHelpers) => token.ordered
              ? { type: 'orderedList', attrs: { start: token.start || 1 }, content: helpers.parseChildren(token.items ?? []) }
              : [],
          })
        case 'listItem':
          return extension.extend({
            // How Tiptap writes an empty item; without it, `- a` and an empty item below it would be a heading.
            parseMarkdown(token, helpers) {
              return this.parent?.(token.text?.trim() === '&nbsp;' ? { ...token, tokens: [] } : token, helpers) ?? []
            },
          })
        case 'link':
          return extension.extend({
            renderMarkdown(node, helpers, context) {
              const href = node.attrs?.href as string | null
              // `[a](https://a.b/x y)` and `[a](https://a.b/x\))` would end inside the address.
              const written = href === null || !/[\s()<>\\]/.test(href) ? node
                : { ...node, attrs: { ...node.attrs, href: `<${href.replace(/[<>\\\n]/g, encodeURIComponent)}>` } }
              return this.parent?.(written, helpers, context) as string
            },
          })
        default:
          return extension
      }
    })
  },
})

const taskListTokenizer = TaskList.config.markdownTokenizer!
const NoteTaskList = TaskList.extend({
  markdownTokenizer: {
    ...taskListTokenizer,
    // Tiptap splits the whole rest of the note into lines at every block, which takes seconds in a long one.
    tokenize: (source, tokens, lexer) => /^\s*[-+*]\s+\[[ xX]\]\s/.test(source) ? taskListTokenizer.tokenize(source, tokens, lexer) : undefined,
  },
})

const NoteImage = Image.extend({
  // The same rule as dsh's own Markdown: only absolute HTTP(S) images load, anything else shows its description.
  renderHTML({ node, HTMLAttributes }) {
    const { src, alt } = node.attrs as { src: string | null; alt: string | null }
    return /^https?:\/\//i.test(src ?? '')
      ? ['img', mergeAttributes(HTMLAttributes, { referrerpolicy: 'no-referrer' })]
      : ['span', { 'data-image': src ?? '', title: src ?? '' }, (alt ?? '') || (src ?? '')]
  },
}).configure({ inline: true })

export const noteExtensions: AnyExtension[] = [
  kit,
  MarkdownSource,
  FootnoteReference,
  NoteImage,
  NoteTaskList,
  // Read out as the task itself, in whatever language it is written.
  TaskItem.configure({ nested: true, a11y: { checkboxLabel: item => item.firstChild?.textContent ?? '' } }),
  Table.configure({ resizable: false }),
  TableRow,
  // One line of Markdown holds a whole table row, so a cell has no blocks to choose from.
  TableHeader.extend({ content: 'paragraph' }),
  TableCell.extend({
    content: 'paragraph',
    addKeyboardShortcuts: () => ({
      Enter: ({ editor }) => (editor.isActive('tableCell') || editor.isActive('tableHeader')) && editor.commands.setHardBreak(),
    }),
  }),
  Markdown,
]

function textOf(node: JSONContent): string {
  return (node.content ?? []).map(child => child.text ?? '').join('')
}
