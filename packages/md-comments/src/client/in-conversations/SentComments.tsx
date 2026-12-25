/** A message with the comments on a file, as the conversation shows it: how many, and which when the user wants to know. */
import type { UserTextNodeProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import { nameOf } from '../sending/file-message.ts'
import { SentChip } from '../../shared-with-plugins/client/SentChip.tsx'
import type {} from './user-text.ts'

export function SentComments({ node: { data: { path, comments, isAlone } }, interactive, t }: UserTextNodeProps<'mdComments'> & PropsLocale<'mdComments'>) {
  return comments.length === 0 ? undefined : <SentChip label={t('chat.commentsOn', { name: nameOf(path), count: comments.length })} comments={comments} interactive={interactive} isAlone={isAlone} />
}
