/** Comments in a message the user has sent: how many, and which when the user wants to know. All else that was added to it is left out. */
import { useContext } from 'react'
import type { UserTextNodeProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { InjectFace, PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import { SentChip } from '../../../../md-comments/src/shared-with-plugins/client/SentChip.tsx'
import { titleIn } from '../begun.ts'
import { useMissing, type NoteNameInjected } from './NoteName.tsx'
import { Over } from '../../../../quick-chat/src/client/chat-box/over.ts'

export type SentCommentsInjected = Omit<NoteNameInjected, 'openNote'>
type SentCommentsProps = UserTextNodeProps<'agentNote'> & InjectFace<SentCommentsInjected> & PropsLocale<'agentNote'>

export function SentComments(props: SentCommentsProps) {
  return props.node.data.comments.length === 0 ? undefined : <Comments {...props} />
}

function Comments({ node: { data: { path, comments, isAlone } }, interactive, useLibrary, refresh, t }: SentCommentsProps) {
  const isBeside = useContext(Over) === path
  const title = useLibrary(titleIn(path))
  useMissing(isBeside ? '' : title, refresh)
  return (
    <SentChip
      label={isBeside || !title ? t('chat.comments', { count: comments.length }) : t('chat.commentsOn', { title, count: comments.length })}
      comments={comments}
      interactive={interactive}
      isAlone={isAlone}
    />
  )
}
