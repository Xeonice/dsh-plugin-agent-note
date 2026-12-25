/** What a note view does with conversations: on the page there is one over the note, in the sidebar the note is beside one. */
import type { PropsRenderFactories } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { Translate } from '../locales.ts'
import { NoteBox } from '../quick-chat/NoteBox.tsx'
import type { Talking } from './NoteView.tsx'
import { SendBar } from '../sending/SendBar.tsx'
import type { Talk } from '../sending/conversations.ts'

export function talkingOnPage(talk: Talk, renderFactorySlot: PropsRenderFactories['renderFactorySlot'], t: Translate): Talking {
  return {
    sessions: talk.sessions,
    box: note => <NoteBox talk={talk} conversation={over => renderFactorySlot('agent-note.chat', over)} {...note} t={t} />,
    open: session => talk.open(session),
  }
}

export function talkingBeside(talk: Talk, session: string, t: Translate): Talking {
  return {
    sessions: talk.sessions,
    sendBar: sending => <SendBar talk={talk} beside={session} {...sending} t={t} />,
    ask: ({ passage: { exact, heading }, ...note }) => {
      talk.offer(session, note)
      talk.quote(session, { passage: exact, ...heading === undefined ? {} : { heading } })
      talk.focus(session)
    },
    open: session => talk.open(session),
  }
}
