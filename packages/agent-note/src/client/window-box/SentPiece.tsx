/** A piece in a message the user has sent: where it is from, and all of it when the user points at that. */
import { QuotePreview } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { UserTextNodeProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from './sent-pieces.ts'

export function SentPiece({ node: { data: { label, place, text, gap } } }: UserTextNodeProps<'agentNotePiece'>) {
  return <><span className="agent-note-piece"><QuotePreview text={text} summary={{ label, title: place, body: text }} /></span>{gap}</>
}
