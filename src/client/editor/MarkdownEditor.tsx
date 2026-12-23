/** The one editing surface: a Markdown note shown formatted while it is edited, with a toolbar above it. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { IconWarningOutlineRegular, Toast } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { Placeholder } from '@tiptap/extensions'
import { Fragment, Slice, type Node, type Schema } from '@tiptap/pm/model'
import { Selection } from '@tiptap/pm/state'
import { EditorContent, useEditor, type Editor } from '@tiptap/react'
import { IMAGE_TYPES } from '../../shared.ts'
import { failureText } from '../failure.ts'
import type { Translate } from '../locales.ts'
import { pasteBlock, pasteCode } from './code.ts'
import { codeView } from './CodeBlock.tsx'
import { codeColors } from './coloring.ts'
import { Grammars, LANGUAGES } from './Grammars.tsx'
import { canOpen, openAddress } from './links.ts'
import { NoteMarkdown, changeBetween } from './markdown.ts'
import { dropPlace, pastedPictures, placePictures, waitingPictures, type NotePictures } from './pictures.ts'
import { extensionsWith } from './schema.ts'
import { slashMenu } from './SlashMenu.tsx'
import { Toolbar } from './Toolbar.tsx'

/** Files dragged over the note are for the note, not for the conversation beside it. */
const keepFiles = (_view: unknown, event: DragEvent): boolean => {
  if (event.dataTransfer?.types.includes('Files') === true) event.stopPropagation()
  return false
}

export function MarkdownEditor({ text, readOnly = false, autoFocus = false, pictures, onChange, onSave, t }: {
  /** What the note says now. Text this editor did not write itself is loaded into it. */
  text: string
  readOnly?: boolean
  autoFocus?: boolean
  /** Those of this note. An editor stays with the note it was made for. */
  pictures: NotePictures
  onChange: (text: string) => void
  onSave: () => void
  t: Translate
}) {
  /** The note this editor was loaded from, and the text its document stands for. */
  const note = useRef<{ readonly editor: Editor; readonly markdown: NoteMarkdown; text: string }>(undefined)
  const chooser = useRef<HTMLInputElement>(null)
  const [failure, setFailure] = useState<{ readonly text: string; readonly id: number }>()
  const place = (files: readonly File[], at: number | 'selection'): void => {
    // A note that has been closed meanwhile still gets its pictures.
    const leave = (doc: Node): void => { onChange(note.current!.markdown.save(doc)) }
    void placePictures(editor, files, at, pictures, leave).then(([cause]) => {
      if (cause !== undefined) setFailure({ text: failureText(cause, t), id: Date.now() })
    })
  }
  const choosePictures = (): void => { chooser.current?.click() }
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
    ],
    editable: !readOnly,
    shouldRerenderOnTransaction: false,
    // The parser below has read the pasted signs already.
    enablePasteRules: false,
    editorProps: {
      attributes: { 'aria-label': t('editor.label') },
      // Pasted text is Markdown here. Shift-paste keeps it as it is.
      clipboardTextParser: (pasted, context, plain, view) => context.node(-1)?.type.spec.tableRole !== undefined ? inOneCell(pasted, view.state.schema)
        : plain ? undefined as unknown as Slice
        : Slice.maxOpen(new NoteMarkdown(pasted, view.state.schema).doc.content),
      // A line break in the source of a web page is a space. One in a copy of our own text is not.
      transformPastedHTML: html => /data-pm-slice|white-space:\s*pre/.test(html)
        ? html
        // The line break that ends the code of a `pre` is not shown there.
        : html.replace(/(?:\r?\n|<br\s*\/?>)((?:<\/\w+>)*<\/pre>)/gi, '$1').replace(/<pre\b[\s\S]*?<\/pre>|\s*[\r\n]\s*/gi, found => found.startsWith('<') ? found : ' '),
      handlePaste: (view, event, slice) => {
        const { $from } = view.state.selection
        const files = pastedPictures(event.clipboardData)
        if (files.length > 0) {
          place(files, 'selection')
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
        const { content } = new NoteMarkdown(pasted, view.state.schema).doc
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
          // Browsers add a file to a picture that is only moved within the note.
          if (view.dragging !== null || files.length === 0 || !view.editable) return false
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
      if (note.current?.editor !== editor) return
      const next = note.current.markdown.save(editor.state.doc)
      if (next === note.current.text) return
      note.current.text = next
      onChange(next)
    },
  })

  useLayoutEffect(() => {
    if (note.current?.editor === editor && note.current.text === text) return
    const first = note.current?.editor !== editor
    const markdown = new NoteMarkdown(text, editor.schema)
    note.current = { editor, markdown, text }
    show(editor, markdown)
    // Loading leaves the caret behind the text, and the toolbar shows the style at the caret.
    if (first) editor.commands.setTextSelection(0)
    if (first && autoFocus) editor.commands.focus()
  }, [editor, text, autoFocus])

  useEffect(() => { editor.setEditable(!readOnly, false) }, [editor, readOnly])

  return (
    <>
      {!readOnly && <Toolbar editor={editor} onPicture={choosePictures} t={t} />}
      <EditorContent className="agent-note-text" editor={editor} />
      <Grammars editor={editor} />
      <input
        ref={chooser}
        type="file"
        accept={Object.values(IMAGE_TYPES).join()}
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

/** Replace only the blocks that differ, so the caret stays where the user left it in all the others. */
function show(editor: Editor, markdown: NoteMarkdown): void {
  const change = changeBetween(editor.state.doc, markdown.doc.children)
  // Someone else's change is not the user's to undo.
  if (change !== undefined) editor.view.dispatch(editor.state.tr.replaceWith(change.from, change.to, change.nodes).setMeta('addToHistory', false))
}

/** Lines of text in a table cell. As paragraphs, which is what the editor takes them for, they would overwrite the cells beside it. */
function inOneCell(text: string, schema: Schema): Slice {
  return new Slice(Fragment.from(text.trimEnd().split(/\r\n?|\n/).flatMap((line, at) => [...at === 0 ? [] : [schema.nodes.hardBreak!.create()], ...line === '' ? [] : [schema.text(line)]])), 0, 0)
}
