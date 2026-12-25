/** What a document may contain, as Tiptap extensions, with the gaps in Tiptap's own Markdown output closed. */
import { Mark, Node, markInputRule, mergeAttributes, type AnyExtension, type NodeViewRenderer, type MarkdownParseHelpers, type MarkdownRendererHelpers, type MarkdownToken, type JSONContent, type RenderContext } from '@tiptap/core'
import Image, { type ImageOptions } from '@tiptap/extension-image'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import { Markdown } from '@tiptap/markdown'
import type { MarkType } from '@tiptap/pm/model'
import StarterKit from '@tiptap/starter-kit'
import { CodeKeys, infoOf, type CodeKeysOptions } from '../code-blocks/code.ts'
import { COLOR_TAGS, PAPER, coloredTextAt, inColors, shadeOf, tagsOf, type Colors } from './colors.ts'
import { codeAsMarkdown, fencedAt, indentationOf, languageOf } from './fences.ts'
import { plainWords, type Pictures } from '../editor/pictures.ts'
import { CarefulUndo } from '../editor/undo.ts'

/** Markdown the editor has no rich form for, such as frontmatter and raw HTML: shown and edited as it is written. */
export const SOURCE = 'markdownSource'

const MarkdownSource = Node.create({
  name: SOURCE,
  group: 'block',
  content: 'text*',
  marks: '',
  code: true,
  defining: true,
  // Before the `pre` of a code block, which a copied one would come back as.
  parseHTML: () => [{ tag: 'pre[data-markdown-source]', preserveWhitespace: 'full', priority: 60 }],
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

/** Colours that end where another mark goes on, or cover a line break. Also only for writing. */
export const ColorTags = Node.create({
  name: COLOR_TAGS,
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes: () => ({ html: { default: '' }, marks: { default: [] } }),
  renderMarkdown: node => node.attrs?.html as string,
})

/** A colour as it is written in the file, and the shade the stylesheet shows it in. The clipboard takes it as a style. */
const colorAttribute = (kind: 'ink' | 'paper', style: string) => ({
  color: {
    default: PAPER.yellow,
    parseHTML: (element: HTMLElement) => {
      const color = element.getAttribute(`data-${kind}`)
      return color === null || shadeOf(color) === undefined ? PAPER.yellow : color
    },
    renderHTML: ({ color }: Record<string, unknown>) => ({ [`data-${kind}`]: color, 'data-md-shade': shadeOf(color as string), style: `${style}:${color as string}` }),
  },
})

/** Around the marks that are signs, so that those stand beside a tag and not beside a letter. */
const TextColor = Mark.create({
  name: 'textColor',
  priority: 190,
  addAttributes: () => colorAttribute('ink', 'color'),
  // Browsers copy the colour of all text along with it, so only that of a document counts.
  parseHTML: () => [{ tag: 'span[data-ink]' }],
  renderHTML: ({ HTMLAttributes }) => ['span', HTMLAttributes, 0],
  renderMarkdown: (node, helpers) => wrapped({ ink: node.attrs?.color as string }, helpers.renderChildren(node.content ?? [])),
  // One tag can say both colours, so both marks are read here.
  markdownTokenName: 'coloredText',
  markdownTokenizer: {
    name: 'coloredText',
    level: 'inline',
    start: source => source.search(/<(?:span|mark|font)\b/i),
    tokenize: (source, _tokens, lexer) => {
      const found = coloredTextAt(source)
      return found && { type: 'coloredText', raw: found.raw, colors: found.colors, tokens: lexer.inlineTokens(found.text) }
    },
  },
  parseMarkdown: (token, helpers) => helpers.parseInline(token.tokens ?? []).map(node => inColors(node, token.colors as Colors)),
})

const Highlight = Mark.create({
  name: 'highlight',
  priority: 200,
  addAttributes: () => colorAttribute('paper', 'background-color'),
  parseHTML: () => [{ tag: 'mark' }],
  renderHTML: ({ HTMLAttributes }) => ['mark', HTMLAttributes, 0],
  renderMarkdown: (node, helpers) => wrapped({ paper: node.attrs?.color as string }, helpers.renderChildren(node.content ?? [])),
})

const wrapped = (colors: Colors, text: string): string => tagsOf(colors).open + text + tagsOf(colors).close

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
        case 'undoRedo':
          return CarefulUndo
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
          return (extension as Node<{ nodeView?: NodeViewRenderer }>).extend({
            addAttributes: () => ({
              // All of the info string, because the rest of it belongs to the block too. `languageOf` finds the language in it.
              language: { default: null, parseHTML: infoOf, renderHTML: ({ language }: Record<string, unknown>) => language === null ? {} : { 'data-language': language } },
              // How the block starts in the file, so that an edited one keeps its form.
              opening: { default: '```', rendered: false, parseHTML: () => '```' },
            }),
            // CodeKeys does both: what is typed, and what comes from VS Code.
            addInputRules: () => [],
            addProseMirrorPlugins: () => [],
            addNodeView() { return this.options.nodeView ?? null },
            // Other programs look for `language-js`, and have no use for the rest.
            renderHTML({ node, HTMLAttributes }) {
              const language = languageOf((node.attrs.language as string | null) ?? '')
              return ['pre', HTMLAttributes, ['code', language === '' ? {} : { class: `language-${language}` }, 0]]
            },
            // Tiptap leaves out a block whose fence is indented.
            parseMarkdown(token, helpers) {
              const fenced = token.codeBlockStyle === 'indented' ? undefined : fencedAt(token.raw!)
              const opening = fenced?.opening ?? indentationOf(token.raw!)
              const code = fenced?.code ?? token.text!
              return helpers.createNode('codeBlock', { language: fenced?.info || null, opening }, code === '' ? [] : [helpers.createTextNode(code)])
            },
            renderMarkdown: (node: JSONContent, _helpers: MarkdownRendererHelpers, context: RenderContext) => {
              const { language, opening } = node.attrs as { language: string | null; opening: string }
              const above = context.previousNode
              const isBeside = context.parentType === 'listItem' && above?.type === 'paragraph' && !above.content?.length
              // Behind a "> " a tab is not wide enough, and beside a bullet a fence has no indentation of its own.
              const start = context.parentType === 'doc' ? opening : indentationOf(opening) !== '' ? '    ' : isBeside ? opening.trimStart() : opening
              // An empty item of an inner list is written as `&nbsp;`, and indented code would be more of that text.
              const indents = !takesInCode(above?.type, above?.attrs) && !(isBeside && context.level > 1)
              const code = codeAsMarkdown(textOf(node), language ?? '', start, indents)
              // No blank line parts the blocks of an item, and right below its text indented code would be more of that.
              return indentationOf(code) !== '' && /Item$/.test(context.parentType ?? '') && above?.content?.length ? `\n${code}` : code
            },
          })
        case 'paragraph':
          return (extension as Node).extend({
            // Without this, typing in a paragraph of several lines turns the ends of all its lines into line breaks.
            whitespace: 'pre',
            // Tiptap lifts a picture out of its paragraph, but pictures are inline here, as they are in Markdown.
            parseMarkdown(token, helpers) {
              return token.tokens?.length === 1 && token.tokens[0]?.type === 'image'
                ? helpers.createNode('paragraph', undefined, helpers.parseInline(token.tokens))
                : this.parent?.(token, helpers) ?? []
            },
            // Text that only looks like a heading, list or quote must not become one when the document is opened again.
            renderMarkdown(node, helpers, context) {
              return (this.parent?.(node, helpers, context) as string)
                .replace(/^( *)(#{1,6}(?=\s|$)|[-+](?=\s|$)|-{2,} *$|=+ *$|&gt;)/gm, '$1\\$2')
                .replace(/^( *\d{1,9})([.)](?=\s|$))/gm, '$1\\$2')
                .replaceAll('\\&gt;', '\\>')
            },
          })
        case 'heading':
          return extension.extend({
            // The line after a line break would be a paragraph.
            renderMarkdown(node, helpers, context) { return (this.parent?.(node, helpers, context) as string).replace(/ *\n/g, '<br>') },
          })
        case 'code':
          // Tiptap lets nothing else mark code, but `**`a.ts`**` and links to code are everyday Markdown. In Markdown
          // nothing inside code is a sign, so it is the innermost mark.
          return extension.extend({ excludes: '', priority: 50 })
        case 'horizontalRule':
          return extension.extend({
            // No blank line parts the blocks of an item, and `---` right below its text would make that a heading.
            renderMarkdown: (_node: JSONContent, _helpers: MarkdownRendererHelpers, context: RenderContext) => /^(?:list|task)Item$/.test(context.parentType ?? '') ? '***' : '---',
          })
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
            parseMarkdown(token, helpers) {
              // How Tiptap writes an empty item; without it, `- a` and an empty item below it would be a heading.
              if (token.text?.trim() === '&nbsp;') return this.parent?.({ ...token, tokens: [] }, helpers) ?? []
              // Text right below the code of an item, without a blank line, is no paragraph to the parser.
              const tokens = token.tokens ?? []
              const isParted = tokens.slice(1).some(inner => inner.type === 'text')
              return this.parent?.(isParted ? { ...token, tokens: tokens.map(inner => inner.type === 'text' ? { ...inner, type: 'paragraph' } : inner) } : token, helpers) ?? []
            },
            // The lines after a line break belong under the text, as Tiptap has them in a checklist. A line that
            // starts with the tag of a colour would leave the list otherwise.
            renderMarkdown(node, helpers, context) {
              const first = context.parentType === 'orderedList' ? (context.meta?.parentAttrs as { start?: number } | undefined)?.start ?? 1 : undefined
              const indent = ' '.repeat(first === undefined ? 2 : `${first + context.index}. `.length)
              const item = this.parent?.(node, { ...helpers, renderChildren: (...from) => helpers.renderChildren(...from).replaceAll('\n', `\n${indent}`) }, context) as string
              // Code that an item starts with stands beside its bullet.
              const short = item.replace(new RegExp(`^(\\S+) (?:&nbsp;)?\\n${indent}(?=\`\`\`|~~~)`), '$1 ')
              // The parser takes `- ` and `1. ` at the start of a list for text, but not `-` and `1.`.
              return context.index === 0 ? short.replace(/^(\S+) (?=\n|$)/, '$1') : short
            },
          })
        case 'link':
          return extension.extend({
            // Tiptap marks only the text in a link, and would lose the one around a picture.
            parseMarkdown(token, helpers) {
              const link = this.parent!(token, helpers) as { content: JSONContent[]; attrs: Record<string, unknown> }
              return { ...link, content: link.content.map(node => node.type === 'image' ? { ...node, marks: [...node.marks ?? [], { type: 'link', attrs: link.attrs }] } : node) } as unknown as JSONContent
            },
            renderMarkdown(node, helpers, context) {
              return this.parent?.({ ...node, attrs: { ...node.attrs, href: whole(node.attrs?.href as string | null) } }, helpers, context) as string
            },
          })
        default:
          return extension
      }
    })
  },
})

/** Whether indented code would become a part of what is above it. */
export const takesInCode = (type: string | undefined, attrs: Record<string, unknown> | undefined): boolean =>
  /List$/.test(type ?? '') || (type === 'codeBlock' && indentationOf(attrs!.opening as string) !== '')

/** An address as Markdown reads it back: `(https://a.b/x y)` and `(https://a.b/x\))` would end inside it. */
const whole = (address: string | null): string | null =>
  address === null || !/[\s()<>\\]/.test(address) ? address : `<${address.replace(/[<>\\\n]/g, encodeURIComponent)}>`

const taskListTokenizer = TaskList.config.markdownTokenizer!
const Tasks = TaskList.extend({
  markdownTokenizer: {
    ...taskListTokenizer,
    // Tiptap splits the whole rest of the document into lines at every block, which takes seconds in a long one.
    tokenize: (source, tokens, lexer) => /^\s*[-+*]\s+\[[ xX]\]\s/.test(source) ? taskListTokenizer.tokenize(source, tokens, lexer) : undefined,
  },
})

interface PictureOptions extends ImageOptions {
  /** Those of the open document. Without them, every picture shows its description. */
  pictures: Pick<Pictures, 'urlOf' | 'follow'>
}

const Picture = Image.extend<PictureOptions>({
  addOptions() {
    return { ...this.parent!(), inline: true, pictures: { urlOf: () => undefined, follow: () => () => {} } }
  },
  addAttributes() {
    // From a web page. In a file, whoever wrote it has seen to it that Markdown can hold it.
    const words = (name: string, clean: (text: string) => string) => ({ default: null, parseHTML: (element: HTMLElement) => clean(element.getAttribute(name) ?? '') || null })
    return { ...this.parent!(), alt: words('alt', plainWords), title: words('title', text => text.replace(/\s+/g, ' ').trim()) }
  },
  // Tiptap closes a link before a picture and never writes it again, as in `[![build](badge.svg)](https://a.b)`.
  renderMarkdown(node, helpers, context) {
    const picture = this.parent!({ ...node, attrs: { ...node.attrs, src: whole((node.attrs?.src as string | null) ?? '') } }, helpers, context) as string
    const link = (node.marks ?? []).find(mark => mark.type === 'link')?.attrs as { href: string; title?: string | null } | undefined
    if (link === undefined) return picture
    return `[${picture}](${whole(link.href)}${link.title ? ` "${link.title.replace(/["\\]/g, '\\$&')}"` : ''})`
  },
  // What goes to the clipboard. A picture kept with the document has no address that means anything elsewhere.
  parseHTML: () => [
    { tag: 'img[src]', getAttrs: element => /^https?:\/\//i.test(element.getAttribute('src')!) && null },
    { tag: '[data-image]', getAttrs: element => ({ src: element.getAttribute('data-image') }) },
  ],
  renderHTML({ node, HTMLAttributes: { src, ...attributes } }) {
    const { alt } = node.attrs as { alt: string | null }
    return /^https?:\/\//i.test(src as string ?? '')
      ? ['img', { src: src as string, ...attributes, referrerpolicy: 'no-referrer' }]
      : ['span', { ...attributes, 'data-image': src as string ?? '' }, alt || (src as string ?? '')]
  },
  addNodeView() {
    const { pictures } = this.options
    return ({ node }) => {
      const { src, alt, title } = node.attrs as Record<'src' | 'alt' | 'title', string | null>
      const dom = document.createElement('span')
      dom.className = 'md-editor-picture'
      const describe = (): void => {
        dom.dataset.image = ''
        dom.title = src ?? ''
        dom.textContent = alt || (src ?? '')
      }
      const show = (): void => {
        const url = pictures.urlOf(src ?? '')
        if (url === undefined) return describe()
        const picture = document.createElement('img')
        picture.referrerPolicy = 'no-referrer'
        picture.alt = alt ?? ''
        picture.title = title ?? ''
        picture.onerror = describe
        // What is there stays until the new picture can take its place.
        picture.onload = () => {
          delete dom.dataset.image
          dom.removeAttribute('title')
          dom.replaceChildren(picture)
        }
        picture.src = url
        if (dom.childNodes.length === 0) dom.append(picture)
      }
      show()
      return { dom, destroy: pictures.follow(src ?? '', show) }
    }
  },
})

/** What it takes to show and edit a document, besides what may be in it. */
export interface EditorParts extends Pick<PictureOptions, 'pictures'>, CodeKeysOptions {
  codeView: NodeViewRenderer
}

/** What a document may contain, in an open editor. */
export const extensionsWith = ({ pictures, isLanguage, codeView }: EditorParts): AnyExtension[] => editorExtensions.map(extension =>
  extension === kit ? kit.configure({ codeBlock: { nodeView: codeView } as object })
    : extension === CodeKeys ? CodeKeys.configure({ isLanguage })
    : extension === Picture ? Picture.configure({ pictures })
    : extension)

export const editorExtensions: AnyExtension[] = [
  kit,
  CodeKeys,
  MarkdownSource,
  FootnoteReference,
  Highlight,
  TextColor,
  Picture,
  Tasks,
  // Read out as the task itself, in whatever language it is written.
  TaskItem.configure({ nested: true, a11y: { checkboxLabel: item => item.firstChild?.textContent ?? '' } }),
  Table.extend({
    // Tiptap turns every kind of space in a cell into a plain one, also in rows nobody touched.
    renderMarkdown(node, helpers, context) {
      const spaces: string[] = []
      const hide = (text: string): string => text.replace(/[^\S \t\r\n]|\uE000/g, (space) => { spaces.push(space); return HIDDEN_SPACE })
      const table = this.parent?.(node, { ...helpers, renderChildren: (...from) => hide(helpers.renderChildren(...from)) }, context) as string
      return table.replaceAll(HIDDEN_SPACE, () => spaces.shift()!)
    },
  }).configure({ resizable: false }),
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

/** From the range of characters that have no meaning. */
const HIDDEN_SPACE = '\uE000'

function textOf(node: JSONContent): string {
  return (node.content ?? []).map(child => child.text ?? '').join('')
}
