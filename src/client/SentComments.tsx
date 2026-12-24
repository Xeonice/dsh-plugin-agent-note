/** Comments in a message the user has sent: how many, and which when the user wants to know. */
import { useContext, useId, useState } from 'react'
import type { UserTextNodeProps, UserTextRule } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { InjectFace, PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import { titleIn } from './begun.ts'
import { COMMENT } from './icons.tsx'
import { readMessage, type Told } from './message.ts'
import { useMissing, type NoteNameInjected } from './NoteName.tsx'
import { BesideNote } from './ToolCards.tsx'

declare module '@deepseek-ai/dsh-client-ui-conversation/client' {
  interface UserTextDataMap {
    /** What this plugin wrote around the user's sentence. The comments are at the end of it, and nothing is at the start. */
    agentNote: { readonly path: string; readonly comments: readonly Told[]; readonly isAlone?: boolean }
  }
}

export type SentCommentsInjected = Omit<NoteNameInjected, 'openNote'>
type SentCommentsProps = UserTextNodeProps<'agentNote'> & InjectFace<SentCommentsInjected> & PropsLocale<'agentNote'>

export const sentComments: UserTextRule<'agentNote'> = {
  id: 'agentNote',
  // Before dsh's own rules, which would show each comment as a quote.
  order: -20,
  match(text, from) {
    const parts = readMessage(text)
    if (parts === undefined) return undefined
    if (from === 0) return { id: 'agentNote', start: 0, end: parts.from, data: { path: parts.path, comments: [] } }
    return from <= parts.to ? { id: 'agentNote', start: parts.to, end: text.length, data: { path: parts.path, comments: parts.comments, isAlone: parts.from === parts.to } } : undefined
  },
}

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
