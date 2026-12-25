/** The small bar beside selected text: what a plugin offers to do with it. */
import { useEffect, useRef, useState } from 'react'
import { MenuSurface } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { Editor } from '@tiptap/react'
import { anchorOf, hasText, selectedIn } from './comments.ts'
import { coveredIn } from '../editor/covered.ts'
import type { SelectionAction } from './remarks.ts'

/** Between the bar and the text it is for. */
const GAP = 6
const EDGE = 8

export function SelectionBar({ editor, actions, label }: { editor: Editor; actions: readonly SelectionAction[]; label: string }) {
  const bar = useRef<HTMLDivElement>(null)
  /** Goes up whenever the bar may have to move. It is hidden at 0. */
  const [shown, setShown] = useState(0)

  useEffect(() => {
    const text = editor.view.dom
    /** While the pointer is selecting, the end of the selection is not known yet. */
    let isDragging = false
    const look = (): void => {
      const { selection, doc } = editor.state
      const isOffered = !isDragging && !selection.empty && editor.view.hasFocus() && hasText(doc, selectedIn(selection))
      setShown(count => isOffered ? count + 1 : 0)
    }
    const move = (): void => { setShown(count => count === 0 ? 0 : count + 1) }
    const press = (): void => { isDragging = true }
    const release = (): void => {
      if (!isDragging) return
      isDragging = false
      // The browser clears a selection that was clicked into only after this.
      requestAnimationFrame(look)
    }
    const escape = (event: KeyboardEvent): void => { if (event.key === 'Escape') setShown(0) }
    editor.on('selectionUpdate', look)
    editor.on('focus', look)
    editor.on('blur', look)
    text.addEventListener('pointerdown', press)
    text.addEventListener('keydown', escape)
    window.addEventListener('pointerup', release)
    window.addEventListener('pointercancel', release)
    window.addEventListener('resize', move)
    // Whatever scrolls takes the text along.
    window.addEventListener('scroll', move, true)
    return () => {
      editor.off('selectionUpdate', look)
      editor.off('focus', look)
      editor.off('blur', look)
      text.removeEventListener('pointerdown', press)
      text.removeEventListener('keydown', escape)
      window.removeEventListener('pointerup', release)
      window.removeEventListener('pointercancel', release)
      window.removeEventListener('resize', move)
      window.removeEventListener('scroll', move, true)
    }
  }, [editor])

  useEffect(() => {
    const element = bar.current
    const scroller = editor.view.dom.parentElement
    if (element === null || scroller === null || shown === 0) return
    const { from, to } = selectedIn(editor.state.selection)
    const [start, end] = [editor.view.coordsAtPos(from), editor.view.coordsAtPos(to, -1)]
    const [frame, room, size] = [element.offsetParent!.getBoundingClientRect(), scroller.getBoundingClientRect(), element.getBoundingClientRect()]
    const covered = coveredIn(scroller)
    const bottom = room.bottom - covered.bottom
    // Above the first line, or below the last one where there is no room for that.
    const above = start.top - size.height - GAP
    const top = above >= room.top + covered.top ? above : Math.max(room.top, Math.min(end.bottom + GAP, bottom - size.height - EDGE))
    const left = Math.min(start.left, room.right - size.width - EDGE)
    element.style.top = `${top - frame.top}px`
    element.style.left = `${Math.max(EDGE, left - frame.left)}px`
    // What is laid over the text need not be as wide as that.
    const isSeen = ({ left, top, bottom }: typeof start): boolean => scroller.contains(document.elementFromPoint(left, (top + bottom) / 2))
    // Of a selection that has been scrolled away there is nothing to do it to.
    const isAway = end.bottom < room.top + covered.top || start.top > bottom
    element.style.visibility = isAway && !(isSeen(start) && isSeen(end)) ? 'hidden' : ''
  }, [editor, shown])

  if (shown === 0) return null
  return (
    // The text keeps the selection, and the focus.
    <MenuSurface ref={bar} className="md-editor-selection" role="toolbar" aria-label={label} onMouseDown={(event) => { event.preventDefault() }}>
      {actions.map(({ id, label, icon, shortcut, run }) => (
        <button
          key={id}
          type="button"
          tabIndex={-1}
          aria-keyshortcuts={shortcut?.replace('Mod', 'Meta').replaceAll('-', '+')}
          onClick={() => {
            const passage = anchorOf(editor.state.doc, selectedIn(editor.state.selection))
            setShown(0)
            if (passage !== undefined) run(passage)
          }}
        >
          <span aria-hidden>{icon}</span>
          {label()}
        </button>
      ))}
    </MenuSurface>
  )
}
