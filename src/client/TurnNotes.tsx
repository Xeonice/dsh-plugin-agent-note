/** Below an agent's answer: the notes it has written or changed on the way there. What it did is folded up by then. */
import { useContext, useMemo } from 'react'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type {} from '@deepseek-ai/dsh-client-ui-chat/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { IconListPenOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { titleIn } from './begun.ts'
import type { Library } from './library.ts'
import { isKeptByAgents, nameOf } from './note-call.ts'
import { useMissing } from './NoteName.tsx'
import type { TalkTranslate } from './talk-locales.ts'
import { BesideNote } from './ToolCards.tsx'
import { notesOf, type NoteDeed, type TurnNote } from './turn-notes.ts'

export interface TurnNotesInjected {
  refresh: Library['refresh']
  openNote: () => ((path: string) => void) | undefined
  hooks: { library: Library }
  keyedHooks: {
    /** What was done to notes in a turn, by call. */
    deeds: (turn: string) => ObservableSnapshot<readonly (readonly NoteDeed[])[]>
  }
}

type Props = PropsRuntime<'conversation.chat.turnTail'> & InjectFace<TurnNotesInjected> & PropsLocale<'agentNote'>

export function TurnNotes({ turn, useDeeds, ...props }: Props) {
  const beside = useContext(BesideNote)
  const deeds = useDeeds(String(turn.turn))
  // The one beside the conversation shows for itself what has happened to it.
  const notes = useMemo(() => notesOf((deeds ?? []).flat()).filter(({ path }) => path !== beside), [deeds, beside])
  if (notes.length === 0) return null
  return <div className="agent-note-turn">{notes.map(note => <Row key={note.path} note={note} isBeside={beside !== undefined} {...props} />)}</div>
}

function Row({ note, isBeside, openFile, openNote, refresh, useLibrary, t }: Omit<Props, 'turn' | 'useDeeds'> & { readonly note: TurnNote; readonly isBeside: boolean }) {
  const { path, did } = note
  // dsh's own tools do not say what a note is called.
  const known = useLibrary(titleIn(path))
  useMissing(note.title || known, refresh)
  const title = note.title || known || nameOf(path) || t('chat.untitled')
  // What is in the trash can be restored on the page.
  const open = !isBeside && isKeptByAgents(path) && did.trashed === undefined ? openFile : openNote()
  return (
    <button type="button" title={did.emptied === undefined ? path : title} aria-label={did.emptied === undefined ? t('turn.open', { title }) : t('turn.openTrash')} disabled={open === undefined} onClick={() => { open?.(path) }}>
      <i><IconListPenOutlineRegular size={20} /></i>
      <span>
        <strong>{title}</strong>
        <small>{said(note, t)}</small>
      </span>
    </button>
  )
}

function said({ did }: TurnNote, t: TalkTranslate): string {
  const { wrote, rewrote, edited, asked, question, moved, trashed, restored, emptied } = did
  const answered = (did.changed ?? 0) + (did.declined ?? 0) + (question ?? 0)
  return [
    // A note that is new or has another text as a whole is not told apart by what was done to it after that.
    wrote !== undefined ? t('turn.wrote') : rewrote !== undefined ? t('turn.rewrote') : edited !== undefined ? t('turn.edited', { count: edited }) : '',
    answered > 0 ? t('turn.answered', { count: answered }) : '',
    question === undefined ? '' : t('turn.question', { count: question }),
    asked === undefined ? '' : t('turn.asked', { count: asked }),
    // Where a new note is in the end is no news.
    emptied !== undefined ? t('turn.emptied', { count: emptied }) : trashed !== undefined ? t('turn.trashed') : restored !== undefined ? t('turn.restored') : moved !== undefined && wrote === undefined ? t('turn.moved') : '',
  ].filter(part => part !== '').join(t('turn.and'))
}
