/** Finds the text of an open note for the box that is over it. */
import type { FindUnderneath } from '../quick-chat/subject.ts'

export const textUnder: FindUnderneath = (frame) => {
  const scroller = frame.querySelector<HTMLElement>('.md-editor-text')
  if (scroller === null) return undefined
  // What is drawn between the blocks can be out of sight.
  return { scroller, contentTop: () => scroller.querySelector('.tiptap > :not(.ProseMirror-widget)')?.getBoundingClientRect().top ?? 0 }
}
