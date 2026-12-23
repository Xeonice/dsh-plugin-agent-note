/** The one editing surface: a Markdown note shown formatted while it is edited, with a toolbar above it. */
import { useEffect, useLayoutEffect, useRef } from 'react'
import { Placeholder } from '@tiptap/extensions'
import { Slice } from '@tiptap/pm/model'
import { EditorContent, useEditor, type Editor } from '@tiptap/react'
import type { Translate } from '../locales.ts'
import { canOpen, openAddress } from './links.ts'
import { NoteMarkdown, changeBetween } from './markdown.ts'
import { noteExtensions } from './schema.ts'
import { Toolbar } from './Toolbar.tsx'

export function MarkdownEditor({ text, readOnly = false, autoFocus = false, onChange, onSave, t }: {
  /** What the note says now. Text this editor did not write itself is loaded into it. */
  text: string
  readOnly?: boolean
  autoFocus?: boolean
  onChange: (text: string) => void
  onSave: () => void
  t: Translate
}) {
  /** The note this editor was loaded from, and the text its document stands for. */
  const note = useRef<{ readonly editor: Editor; readonly markdown: NoteMarkdown; text: string }>(undefined)
  const editor = useEditor({
    extensions: [
      ...noteExtensions,
      // Only the first line of an empty note asks for text.
      Placeholder.configure({ placeholder: ({ node, pos }) => pos === 0 && node.type.name === 'heading' ? t('editor.title') : '' }),
    ],
    editable: !readOnly,
    shouldRerenderOnTransaction: false,
    // The parser below has read the pasted signs already.
    enablePasteRules: false,
    editorProps: {
      attributes: { 'aria-label': t('editor.label') },
      // Pasted text is Markdown here. Shift-paste keeps it as it is.
      clipboardTextParser: (pasted, context, plain, view) => plain || context.node(-1)?.type.spec.tableRole !== undefined
        ? undefined as unknown as Slice
        : Slice.maxOpen(new NoteMarkdown(pasted, view.state.schema).doc.content),
      // VS Code adds how its editor shows the text, which would turn copied Markdown into a code block.
      handlePaste: (view, event) => {
        const { $from } = view.state.selection
        if (!/"mode":"markdown"/.test(event.clipboardData?.getData('vscode-editor-data') ?? '') || $from.parent.type.spec.code === true) return false
        const pasted = event.clipboardData!.getData('text/plain')
        if ($from.node(-1)?.type.spec.tableRole !== undefined) return view.pasteText(pasted)
        view.dispatch(view.state.tr.replaceSelection(Slice.maxOpen(new NoteMarkdown(pasted, view.state.schema).doc.content)).scrollIntoView())
        return true
      },
      handleDOMEvents: {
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
      {!readOnly && <Toolbar editor={editor} t={t} />}
      <EditorContent className="agent-note-text" editor={editor} />
    </>
  )
}

/** Replace only the blocks that differ, so the caret stays where the user left it in all the others. */
function show(editor: Editor, markdown: NoteMarkdown): void {
  const change = changeBetween(editor.state.doc, markdown.doc.children)
  // Someone else's change is not the user's to undo.
  if (change !== undefined) editor.view.dispatch(editor.state.tr.replaceWith(change.from, change.to, change.blocks).setMeta('addToHistory', false))
}
