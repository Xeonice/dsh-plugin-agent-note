/** An open document with what there is to say about it, and an agent that writes it anew, for tests. */
import { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { remarksIn, type Remarks } from '../src/client/comments-and-changes/remarks.ts'
import { showBlocks } from '../src/client/editor/show.ts'
import { dispatchTheirs } from '../src/client/editor/undo.ts'
import { MarkdownDoc } from '../src/client/markdown/markdown.ts'
import { editorExtensions } from '../src/client/markdown/schema.ts'
import { withPlugins } from './editor.ts'

export function openWith(remarks: Remarks, text: string) {
  const editor = new Editor({ element: null, extensions: [...editorExtensions, ...remarksIn(remarks)], content: new MarkdownDoc(text).doc.toJSON() })
  withPlugins(editor)
  remarks.attach(editor)
  return {
    editor,
    /** The user types something at the start of the text, some time after what they did before. */
    type: (text: string): void => { editor.view.dispatch(closeHistory(editor.state.tr.insertText(text, 1))) },
    /** An agent writes the file anew, and the page is told what it said before. */
    theirs: (now: string, before = text): void => {
      const { tr } = editor.state
      showBlocks(tr, new MarkdownDoc(now, editor.schema).doc.children)
      dispatchTheirs(editor, tr)
      remarks.compare(before)
    },
  }
}
