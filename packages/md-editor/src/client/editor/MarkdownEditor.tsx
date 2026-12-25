/** The one editing surface: a Markdown document shown formatted while it is edited, with a toolbar above it. */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { IconWarningOutlineRegular, Toast } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { Placeholder } from '@tiptap/extensions'
import { Fragment, Slice, type Node, type Schema } from '@tiptap/pm/model'
import { Selection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { EditorContent, useEditor, type Editor } from '@tiptap/react'
import { failureText } from '../failure.ts'
import type { Translate } from '../locales.ts'
import { pasteBlock, pasteCode } from '../code-blocks/code.ts'
import { codeView } from '../code-blocks/CodeBlock.tsx'
import { codeColors } from '../code-blocks/coloring.ts'
import { coveredIn } from './covered.ts'
import { Grammars, LANGUAGES } from '../code-blocks/Grammars.tsx'
import { canOpen, openAddress } from './links.ts'
import { MarkdownDoc } from '../markdown/markdown.ts'
import { dropPlace, pastedPictures, placePictures, waitingPictures, type Pictures } from './pictures.ts'
import { remarksIn, type Remarks } from '../comments-and-changes/remarks.ts'
import { extensionsWith } from '../markdown/schema.ts'
import { SelectionBar } from '../comments-and-changes/SelectionBar.tsx'
import { showBlocks } from './show.ts'
import { slashMenu } from '../menus/SlashMenu.tsx'
import { Toolbar } from '../menus/Toolbar.tsx'
import { dispatchTheirs } from './undo.ts'

const subscribeNothing = () => (): void => {}

export function MarkdownEditor({ text, readOnly = false, autoFocus = false, pictures, remarks: given, scrollRef, onChange, onSave, t }: {
  /** What the document says now. Text this editor did not write itself is loaded into it. */
  text: string
  readOnly?: boolean
  autoFocus?: boolean
  /** Those of this document. An editor stays with the document it was made for. */
  pictures: Pictures
  /** What there is to say about this document, from the start on: the editor keeps what it was made with. */
  remarks?: Remarks | undefined
  /** Takes the element that scrolls. */
  scrollRef?: ((element: HTMLDivElement | null) => void) | undefined
  onChange: (text: string) => void
  onSave: () => void
  t: Translate
}) {
  /** The document that what is not edited is written like, others that its user can get back to, and the text it all stands for. */
  const loaded = useRef<{ readonly editor: Editor; markdown: MarkdownDoc; others: readonly MarkdownDoc[]; text: string }>(undefined)
  const [remarks] = useState(given)
  const actions = useSyncExternalStore(remarks?.subscribe ?? subscribeNothing, () => remarks?.offered())
  const chooser = useRef<HTMLInputElement>(null)
  const [failure, setFailure] = useState<{ readonly text: string; readonly id: number }>()
  const place = (files: readonly File[], at: number | 'selection'): void => {
    // A document that has been closed meanwhile still gets its pictures.
    const leave = (doc: Node): void => { onChange(loaded.current!.markdown.save(doc)) }
    void placePictures(editor, files, at, pictures, leave).then(([cause]) => {
      if (cause !== undefined) setFailure({ text: failureText(cause, t), id: Date.now() })
    })
  }
  /** Files dragged over the document are for the conversation beside it, unless the document can take them or they are its own. */
  const keepFiles = (view: EditorView, event: DragEvent): boolean => {
    // Browsers add a file to a picture that is only moved within the document.
    const isOurs = pictures.add !== undefined || view.dragging !== null
    if (isOurs && event.dataTransfer?.types.includes('Files') === true) event.stopPropagation()
    return false
  }
  const covered = (): ReturnType<typeof coveredIn> => coveredIn(editor.view.dom.parentElement!)
  const choosePictures = pictures.add && ((): void => { chooser.current?.click() })
  const editor: Editor = useEditor({
    extensions: [
      ...extensionsWith({ pictures, codeView: codeView(t), isLanguage: word => word !== '' && LANGUAGES.of(word) !== undefined }),
      Placeholder.configure({
        placeholder: ({ editor, node, pos }) => node.type.name === 'heading' ? pos === 0 ? t('editor.title') : ''
          : node.type.name === 'paragraph' && editor.state.doc.resolve(pos).depth === 0 ? t('editor.hint') : '',
      }),
      waitingPictures(t('image.adding')),
      slashMenu({ onPicture: choosePictures, t }),
      codeColors(LANGUAGES),
      ...remarks === undefined ? [] : remarksIn(remarks),
    ],
    editable: !readOnly,
    shouldRerenderOnTransaction: false,
    // The parser below has read the pasted signs already.
    enablePasteRules: false,
    editorProps: {
      attributes: { 'aria-label': t('editor.label') },
      // The line with the caret stays in view.
      scrollThreshold: { right: 0, left: 0, get top() { return covered().top }, get bottom() { return covered().bottom } },
      scrollMargin: { right: 5, left: 5, get top() { return covered().top + 5 }, get bottom() { return Math.max(5, covered().bottom) } },
      // Pasted text is Markdown here. Shift-paste keeps it as it is.
      clipboardTextParser: (pasted, context, plain, view) => context.node(-1)?.type.spec.tableRole !== undefined ? inOneCell(pasted, view.state.schema)
        : plain ? undefined as unknown as Slice
        : Slice.maxOpen(new MarkdownDoc(pasted, view.state.schema).doc.content),
      // A line break in the source of a web page is a space. One in a copy of our own text is not.
      transformPastedHTML: html => /data-pm-slice|white-space:\s*pre/.test(html)
        ? html
        // The line break that ends the code of a `pre` is not shown there.
        : html.replace(/(?:\r?\n|<br\s*\/?>)((?:<\/\w+>)*<\/pre>)/gi, '$1').replace(/<pre\b[\s\S]*?<\/pre>|\s*[\r\n]\s*/gi, found => found.startsWith('<') ? found : ' '),
      handlePaste: (view, event, slice) => {
        const { $from } = view.state.selection
        const files = pastedPictures(event.clipboardData)
        if (files.length > 0 && pictures.add !== undefined) {
          place(files, 'selection')
          return true
        }
        // Nothing would take the place of the selected text.
        if (files.length > 0 && slice.size === 0) {
          setFailure({ text: t('image.none'), id: Date.now() })
          return true
        }
        // VS Code adds how its editor shows the text, and what language it is.
        const mode = /"mode":"([^"]+)"/.exec(event.clipboardData?.getData('vscode-editor-data') ?? '')?.[1]
        if ($from.parent.type.spec.code === true) return false
        // Left to itself, the editor puts only the text of a block into a list item or behind other text.
        const pasteIfCode = ({ childCount, firstChild }: Fragment): boolean => childCount === 1 && firstChild!.type.name === 'codeBlock' && pasteBlock(firstChild!)(view.state, view.dispatch)
        if (mode === undefined) return pasteIfCode(slice.content)
        const pasted = event.clipboardData!.getData('text/plain')
        if (!/^(?:markdown|plaintext)$/.test(mode) && pasteCode(pasted, mode)(view.state, view.dispatch)) return true
        if ($from.node(-1)?.type.spec.tableRole !== undefined) return view.pasteText(pasted)
        const { content } = new MarkdownDoc(pasted, view.state.schema).doc
        if (!pasteIfCode(content)) view.dispatch(view.state.tr.replaceSelection(Slice.maxOpen(content)).scrollIntoView())
        return true
      },
      handleDOMEvents: {
        dragenter: keepFiles,
        dragover: keepFiles,
        dragleave: keepFiles,
        drop: (view, event) => {
          keepFiles(view, event)
          const files = [...event.dataTransfer?.files ?? []]
          if (pictures.add === undefined || view.dragging !== null || files.length === 0 || !view.editable) return false
          event.preventDefault()
          view.focus()
          const found = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos
          const at = found === undefined ? view.state.selection.from : dropPlace(view.state.doc, found)
          view.dispatch(view.state.tr.setSelection(Selection.near(view.state.doc.resolve(at))))
          place(files, at)
          return true
        },
        click: (view, event) => {
          const link = (event.target as Element).closest('a')
          if (link === null) return false
          // The browser follows links in text that cannot be edited, also those that lead nowhere from here.
          event.preventDefault()
          const href = link.getAttribute('href')
          if ((!view.editable || event.metaKey || event.ctrlKey) && canOpen(href)) openAddress(href)
          return false
        },
      },
      handleKeyDown: (_view, event) => {
        if (event.key !== 's' || !(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return false
        event.preventDefault()
        onSave()
        return true
      },
    },
    onUpdate: ({ editor }) => {
      if (loaded.current?.editor !== editor) return
      const { doc } = editor.state
      // Without what others changed, the text is what it was, to the letter. An undo of that brings theirs back in the same way.
      const { markdown, others } = loaded.current
      const source = [markdown, ...others, remarks?.original].find(source => source?.isIn(doc)) ?? markdown
      if (source !== markdown) loaded.current = { ...loaded.current, markdown: source, others: [markdown, ...others.filter(other => other !== source)] }
      const next = source.save(doc)
      if (next === loaded.current.text) return
      loaded.current.text = next
      onChange(next)
    },
  })

  useLayoutEffect(() => {
    if (loaded.current?.editor === editor && loaded.current.text === text) return
    const first = loaded.current?.editor !== editor
    const markdown = new MarkdownDoc(text, editor.schema)
    loaded.current = { editor, markdown, others: [], text }
    show(editor, markdown)
    if (!first) remarks?.recompare()
    // Loading leaves the caret behind the text, and the toolbar shows the style at the caret.
    if (first) editor.commands.setTextSelection(0)
    if (first && autoFocus) editor.commands.focus()
  }, [editor, text, autoFocus, remarks])

  // After the text is there to look for them in.
  useEffect(() => remarks?.attach(editor), [editor, remarks])

  useEffect(() => { editor.setEditable(!readOnly, false) }, [editor, readOnly])

  return (
    <>
      {!readOnly && <Toolbar editor={editor} onPicture={choosePictures} t={t} />}
      <EditorContent className="md-editor-text" editor={editor} {...scrollRef && { innerRef: scrollRef }} />
      {!readOnly && actions !== undefined && actions.length > 0 && <SelectionBar editor={editor} actions={actions} label={t('selection.label')} />}
      <Grammars editor={editor} />
      <input
        ref={chooser}
        type="file"
        accept={pictures.accept}
        multiple
        hidden
        onChange={(event) => {
          const files = [...event.target.files ?? []]
          // Choosing the same file again is a change too.
          event.target.value = ''
          editor.commands.focus()
          if (files.length > 0) place(files, editor.state.selection.to)
        }}
      />
      {failure !== undefined && (
        <Toast key={failure.id} text={failure.text} icon={<IconWarningOutlineRegular size={16} />} holdMs={6000} onDone={() => { setFailure(undefined) }} />
      )}
    </>
  )
}

function show(editor: Editor, markdown: MarkdownDoc): void {
  const { tr } = editor.state
  showBlocks(tr, markdown.doc.children)
  if (tr.docChanged) dispatchTheirs(editor, tr)
}

/** Lines of text in a table cell. As paragraphs, which is what the editor takes them for, they would overwrite the cells beside it. */
function inOneCell(text: string, schema: Schema): Slice {
  return new Slice(Fragment.from(text.trimEnd().split(/\r\n?|\n/).flatMap((line, at) => [...at === 0 ? [] : [schema.nodes.hardBreak!.create()], ...line === '' ? [] : [schema.text(line)]])), 0, 0)
}
