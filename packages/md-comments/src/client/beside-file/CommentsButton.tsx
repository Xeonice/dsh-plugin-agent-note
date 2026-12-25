/** The button among the tools for a file that opens its comments, with how many there are to see to. */
import { useSyncExternalStore } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from 'dsh-plugin-md-editor/client'
import { takesComments, type CommentedFiles } from './commented.ts'
import { countOf } from './foot.ts'
import { COMMENT } from '../../shared-with-plugins/client/icons.tsx'

export interface ButtonInjected {
  files: CommentedFiles
}

type ButtonProps = PropsRuntime<'md-editor.file.action'> & InjectFace<ButtonInjected> & PropsLocale<'mdComments'>

export function CommentsButton({ address, document, files, t }: ButtonProps) {
  const file = files.at(address)
  const state = useSyncExternalStore(file.subscribe, file.getSnapshot)
  const { phase } = useSyncExternalStore(document.subscribe, document.getSnapshot)
  if (phase !== 'ready' || !takesComments(state)) return null
  const { count, isToDecide } = countOf(state.now?.threads ?? [])
  const { isOpen } = state
  const label = t(isOpen ? 'side.close' : 'side.open')
  const title = count === 0 ? label : t(isToDecide ? 'side.toDecide' : 'side.unresolved', { label, count })
  return (
    <button type="button" className="md-editor-icon md-comments-toggle" title={title} aria-label={title} aria-expanded={isOpen} onClick={() => { if (isOpen) file.close(); else file.resume() }}>
      {COMMENT}
      {count > 0 && <b>{count}</b>}
    </button>
  )
}
