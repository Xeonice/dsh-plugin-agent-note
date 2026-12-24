/** Comments in a message the user has sent: how many, and which when the user wants to know. All else that was added to it is left out. */
import { useContext, useId, useState } from 'react'
import type { UserTextNodeProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { InjectFace, PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import { titleIn } from './begun.ts'
import { COMMENT } from './icons.tsx'
import { useMissing, type NoteNameInjected } from './NoteName.tsx'
import { BesideNote } from './ToolCards.tsx'

export type SentCommentsInjected = Omit<NoteNameInjected, 'openNote'>
type SentCommentsProps = UserTextNodeProps<'agentNote'> & InjectFace<SentCommentsInjected> & PropsLocale<'agentNote'>

export function SentComments(props: SentCommentsProps) {
  return props.node.data.comments.length === 0 ? undefined : <Comments {...props} />
}

function Comments({ node: { data: { path, comments, isAlone } }, interactive, useLibrary, refresh, t }: SentCommentsProps) {
  const [open, setOpen] = useState(false)
  const list = useId()
  const isBeside = useContext(BesideNote) === path
  const title = useLibrary(titleIn(path))
  useMissing(isBeside ? '' : title, refresh)
  return (
    <span className="agent-note-sent" data-alone={isAlone || undefined}>
      <button type="button" disabled={!interactive} aria-expanded={open} aria-controls={list} onClick={() => { setOpen(!open) }}>
        {COMMENT}
        <span>{isBeside || !title ? t('chat.comments', { count: comments.length }) : t('chat.commentsOn', { title, count: comments.length })}</span>
      </button>
      {open && interactive && (
        <span id={list} role="list">
          {comments.map(({ id, place, passage, text }) => (
            <span key={id} role="listitem">
              <q>{passage ?? place}</q>
              <span>{text}</span>
            </span>
          ))}
        </span>
      )}
    </span>
  )
}
