/**
 * What the user does in the message field and is for the box, before dsh gets it: sending, and adding files. dsh would send
 * the text alone, and by itself.
 */
import { useEffect, useRef, type RefObject } from 'react'
import { pastedFiles } from './picture.ts'

/** dsh's field, to write in. */
export const FIELD = '[data-composer-input]'
const WRITING = `${FIELD}, .quick-chat-plain textarea`

interface FieldEvents {
  /** Nothing in it can be changed right now. */
  readonly isLocked: () => boolean
  /** @param folders - those of the files that only have the name of a folder. */
  readonly onFiles: (files: readonly File[], folders: readonly File[]) => void
  readonly onEnter: () => void
}

const hasFiles = ({ dataTransfer }: DragEvent): boolean => dataTransfer?.types.includes('Files') === true

function foldersIn({ items }: DataTransfer): readonly File[] {
  return [...items].flatMap(item => item.kind === 'file' && item.webkitGetAsEntry()?.isDirectory === true ? item.getAsFile() ?? [] : [])
}

export function useFieldEvents(box: RefObject<HTMLElement | null>, events: FieldEvents): void {
  const latest = useRef(events)
  latest.current = events
  useEffect(() => {
    const element = box.current!
    const isWriting = ({ target }: Event): boolean => target instanceof Element && target.closest(WRITING) !== null
    const take = (event: Event): void => {
      event.preventDefault()
      event.stopPropagation()
    }
    const onFiles = (files: readonly File[], folders: readonly File[] = []): void => { if (!latest.current.isLocked()) latest.current.onFiles(files, folders) }
    const onKeyDown = (event: KeyboardEvent): void => {
      // While the user picks a word, the keys are for that. Safari tells it by the code only.
      if (!isWriting(event) || event.isComposing || event.keyCode === 229) return
      const { key, shiftKey, altKey } = event
      if (key === 'Enter' && !shiftKey && !altKey) {
        take(event)
        if (!event.repeat && !latest.current.isLocked()) latest.current.onEnter()
      } else if (latest.current.isLocked() && ['Enter', 'Backspace', 'Delete'].includes(key)) take(event)
    }
    const onChange = (event: Event): void => {
      const { target } = event
      if (!(target instanceof HTMLInputElement) || target.type !== 'file') return
      const files = [...target.files ?? []]
      take(event)
      // Choosing the same file again is a change too.
      target.value = ''
      if (files.length > 0) onFiles(files)
    }
    const onPaste = (event: ClipboardEvent): void => {
      if (isWriting(event) && latest.current.isLocked()) take(event)
      const files = event.clipboardData === null || !isWriting(event) ? [] : pastedFiles(event.clipboardData)
      if (files.length === 0) return
      take(event)
      onFiles(files)
    }
    /** Files over the box have left the page around it. dsh counts them in and out there, and says all over the page that it takes them. */
    const onDrag = (event: DragEvent): void => { if (hasFiles(event)) take(event) }
    const onDrop = (event: DragEvent): void => {
      if (!hasFiles(event)) return
      take(event)
      onFiles([...event.dataTransfer!.files], foldersIn(event.dataTransfer!))
    }
    const onChanging = (event: Event): void => { if (latest.current.isLocked() && isWriting(event)) take(event) }
    const leaving = new AbortController()
    const options = { capture: true, signal: leaving.signal }
    element.addEventListener('keydown', onKeyDown, options)
    element.addEventListener('change', onChange, options)
    element.addEventListener('paste', onPaste, options)
    for (const kind of ['dragenter', 'dragover', 'dragleave'] as const) element.addEventListener(kind, onDrag, options)
    element.addEventListener('drop', onDrop, options)
    for (const kind of ['beforeinput', 'cut'] as const) element.addEventListener(kind, onChanging, options)
    return () => { leaving.abort() }
  }, [box])
}
