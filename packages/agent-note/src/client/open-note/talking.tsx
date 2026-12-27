/** What a note view does with conversations: on the page there is one over the note, in the sidebar the note is beside one. */
import type { PropsRenderFactories } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { QuickChat } from 'dsh-plugin-quick-chat/client'
import type { Kept } from '../../../../quick-chat/src/shared-with-plugins/client/kept.ts'
import { begun, files, pictures } from '../begun.ts'
import type { Translate } from '../locales.ts'
import { mentionOf, questionAbout } from '../note-to-agent/message.ts'
import { LOWER_MIDDLE, PlaceStore } from '../../../../quick-chat/src/shared-with-plugins/client/place.ts'
import type { Setting } from '../../../../quick-chat/src/shared-with-plugins/client/setting.ts'
import type { Talking } from './NoteView.tsx'
import { SendBar } from './SendBar.tsx'
import { textUnder } from './text-under.ts'

const KEPT: Kept = { typed: begun, pictures, files }
/** Where the box is over the notes, the same for all of them. */
export const place = new PlaceStore('agent-notes.box', LOWER_MIDDLE)
/** It is always over the note, and dsh shows neither a conversation nor a file beside that. */
const SETTING: Setting = { place, hasFade: true, opensBeside: false, offer: undefined, onFile: undefined, shownByDsh: undefined, isOpenAtFirst: false, onPutAway: undefined, isInTheWay: false }

export function talkingOnPage({ Box, talk, openFailure }: QuickChat, renderFactorySlot: PropsRenderFactories['renderFactorySlot']): Talking {
  return {
    sessions: talk.sessions,
    box: over => <Box kept={KEPT} setting={SETTING} findUnderneath={textUnder} renderFactorySlot={renderFactorySlot} {...over} />,
    open: session => talk.open(session),
    openFailure,
  }
}

export function talkingBeside(quickChat: QuickChat, session: string, t: Translate): Talking {
  const { talk, openFailure } = quickChat
  return {
    sessions: talk.sessions,
    sendBar: note => <SendBar quickChat={quickChat} beside={session} note={note} t={t} />,
    ask: ({ path, title, passage: { exact, heading } }) => {
      talk.offer(session, { mention: mentionOf(path), label: title })
      talk.quote(session, questionAbout({ passage: exact, ...heading === undefined ? {} : { heading } }))
      talk.focus(session)
    },
    open: session => talk.open(session),
    openFailure,
  }
}
