/** Hands dsh's highlighter to the editor. dsh shares it as a React hook only, so each language in the document has a component. */
import { useEffect } from 'react'
import { CODE_HIGHLIGHT_EXTENSIONS, languageForPath, useCodeHighlighter } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { useEditorState, type Editor } from '@tiptap/react'
import { languagesIn, setHighlight } from './coloring.ts'
import { Languages } from './languages.ts'

export const LANGUAGES = new Languages(CODE_HIGHLIGHT_EXTENSIONS, languageForPath)

export function Grammars({ editor }: { editor: Editor }) {
  const languages = useEditorState({ editor, selector: ({ editor }) => languagesIn(editor.state) })
  return languages.map(language => <Grammar key={language} editor={editor} language={language} />)
}

function Grammar({ editor, language }: { editor: Editor; language: string }) {
  const highlight = useCodeHighlighter(language)
  // Asking for the first time makes dsh load the grammar, which renders this again.
  const isReady = highlight('') !== undefined
  useEffect(() => { if (isReady) setHighlight(editor.view, language, highlight) }, [editor, language, isReady])
  return null
}
