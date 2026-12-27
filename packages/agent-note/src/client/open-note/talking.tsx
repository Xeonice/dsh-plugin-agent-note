/** What a note view does with conversations: on the page there is one over the note, in the sidebar the note is beside one. */
import type { PropsRenderFactories } from '@deepseek-ai/dsh-client-ui-slots/client'
import { begun, pictures } from '../begun.ts'
import type { Translate } from '../locales.ts'
import { mentionOf, questionAbout } from '../note-to-agent/message.ts'
import { ChatBox } from '../../../../quick-chat/src/client/chat-box/ChatBox.tsx'
import type { Kept } from '../../../../quick-chat/src/shared-with-plugins/client/kept.ts'
import { LOWER_MIDDLE, PlaceStore } from '../../../../quick-chat/src/shared-with-plugins/client/place.ts'
import type { Setting } from '../../../../quick-chat/src/shared-with-plugins/client/setting.ts'
import type { Talk } from '../../../../quick-chat/src/client/sending/conversations.ts'
import type { Talking } from './NoteView.tsx'
import { SendBar } from './SendBar.tsx'
import { textUnder } from './text-under.ts'

const KEPT: Kept = { typed: begun, pictures }
/** Where the box is over the notes, the same for all of them. */
export const place = new PlaceStore('agent-notes.box', LOWER_MIDDLE)
/** It is always over the note, and dsh shows neither a conversation nor a file beside that. */
const SETTING: Setting = { place, hasFade: true, takesAllDrops: true, opensBeside: false, offers: [], shownByDsh: undefined, isOpenAtFirst: false, onPutAway: undefined, isInTheWay: false }

export function talkingOnPage(talk: Talk, renderFactorySlot: PropsRenderFactories['renderFactorySlot'], t: Translate): Talking {
  return {
    sessions: talk.sessions,
    box: over => <ChatBox talk={talk} kept={KEPT} setting={SETTING} findUnderneath={textUnder} conversation={over => renderFactorySlot('agent-note.chat', over)} {...over} t={t} />,
    open: session => talk.open(session),
  }
}

export function talkingBeside(talk: Talk, session: string, t: Translate): Talking {
  return {
    sessions: talk.sessions,
    sendBar: note => <SendBar talk={talk} beside={session} note={note} t={t} />,
    ask: ({ path, title, passage: { exact, heading } }) => {
      talk.offer(session, { mention: mentionOf(path), label: title })
      talk.quote(session, questionAbout({ passage: exact, ...heading === undefined ? {} : { heading } }))
      talk.focus(session)
    },
    open: session => talk.open(session),
  }
}
