/** The right sidebar tab: a note beside a conversation, the agent's or one of the user's own that the agent has named. */
import { useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Button, IconRightUpOutlineRegular, IconWarningOutlineRegular, Toast } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-api-workspace-files/client'
import type {} from '@deepseek-ai/dsh-client-resources/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import { Message, failureText, useDocument, type OpenDocuments, type Pictures } from 'dsh-plugin-md-editor/client'
import type { NoteAddress } from './address.ts'
import { titleIn, whereIn } from '../begun.ts'
import type { NoteApi } from '../api.ts'
import { leadOf } from './lead.ts'
import { isInTrash, type Library } from '../library.ts'
import { takeAlong, useMoves } from '../moves.ts'
import { useMissing } from '../in-conversations/NoteName.tsx'
import { NoteView } from '../open-note/NoteView.tsx'
import type { Side } from '../open-note/SidePane.tsx'
import type { TalkSource } from '../../../../quick-chat/src/client/sending/conversations.ts'
import { talkingBeside } from '../open-note/talking.tsx'

export interface NoteTabInjected {
  documents: OpenDocuments
  library: Library
  noteAt: (address: string) => NoteAddress | undefined
  picturesOf: (path: () => string) => Pictures
  locate: (sessionId: string, path: string) => Promise<string>
  margins: Pick<NoteApi, 'margin' | 'changeMargin' | 'follow'>
  /** Show a note in the notes page; undefined where dsh has no room for one. */
  openPage: () => ((path: string) => void) | undefined
  readonly hooks: { readonly library: Library; readonly talk: TalkSource }
}

/** What was shown beside each note when the user last saw its tab. */
const sides = new Map<string, Side | undefined>()

type NoteTabProps = PropsRuntime<'sidebar.right.pane.tab'> & InjectFace<NoteTabInjected> & PropsLocale<'agentNote'>

export function NoteTab({ useTabInfo, useResource, documents, library, noteAt, picturesOf, locate, margins, openPage, useLibrary, useTalk, t }: NoteTabProps) {
  const { signal, navigation: { address, revision } } = useTabInfo().tab
  const list = useLibrary(state => state.list)
  // With the list it is known where the library is, and that can make a note of an address.
  const note = useMemo(() => noteAt(address), [address, list?.library, noteAt])
  const talk = useTalk(state => state)
  const isFresh = useMoves(list, talk, { documents, library, margins })

  const lead = leadOf(signal)
  const last = useSyncExternalStore(lead.subscribe, () => lead.pathOf(address))
  /** What the Host has said since the tab came to the front. The note may have gone on before that, with what is begun beside it. */
  const [answer, setAnswer] = useState<{ readonly address: string; readonly error?: string }>()
  const now = answer?.address === address ? answer : undefined
  const path = now !== undefined && now.error === undefined ? last : undefined
  const isDirty = (path: string): boolean => documents.at(path)?.dirty === true
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (note === undefined) return
    let current = true
    const from = lead.startOf({ address, revision }, note.path)
    const before = library.getSnapshot().list
    locate(note.sessionId, from).then(async (to) => {
      takeAlong(path => path === from ? to : path, { documents, talk })
      // What is begun can be with another path that the note had in between, and only the list knows that one.
      await library.refresh()
      if (!current) return
      const { list } = library.getSnapshot()
      const at = list === undefined || list === before ? to : whereIn(list, to)
      // What the user has typed is with the path the Host had for the note, and the address may have another.
      const typed = list?.moved.find(move => move.to === at && isDirty(move.from))?.from
      lead.goOn({ address, revision }, typed ?? from, at, isDirty)
      setAnswer({ address })
    }, (error: unknown) => {
      // The note that is shown stays.
      if (current) setAnswer(last => last !== undefined && last.address === address && last.error === undefined ? last : { address, error: error instanceof Error ? error.message : String(error) })
    })
    return () => { current = false }
  }, [address, attempt, documents, lead, library, locate, note, revision, talk])
  // Agents move their notes, and so does the user on the page.
  useLayoutEffect(() => {
    if (list !== undefined && isFresh && path !== undefined) lead.goOn({ address, revision: lead.getSnapshot()!.revision }, path, whereIn(list, path), isDirty)
  }, [list])
  const document = useDocument(documents, path)
  // The document stays the same when its file goes somewhere else, and so does all that shows it.
  const pictures = useMemo(() => {
    if (document === undefined || path === undefined) return undefined
    let last = path
    return picturesOf(() => last = documents.pathOf(document) ?? last)
  }, [document, documents, picturesOf])

  const [failure, setFailure] = useState<{ readonly text: string; readonly id: number }>()
  const restore = async (path: string): Promise<void> => {
    try {
      await library.change({ kind: 'restore', path })
    } catch (cause: unknown) {
      setFailure({ text: failureText(cause, t), id: Date.now() })
    }
  }

  const [side, setSide] = useState(() => sides.get(address))
  useEffect(() => { sides.set(address, side) }, [address, side])
  const talking = useMemo(() => note === undefined || talk === undefined ? undefined : talkingBeside(talk, note.sessionId, t), [note, talk, t])

  // The Host watches the file for every viewer of this address; its version says when to look again.
  // Of a file it can no longer read it keeps the last version, which says nothing.
  const file = useResource<'file'>(address)
  const version = file.status === 'live' ? file.value?.version : undefined
  useEffect(() => { void document?.sync(version) }, [document, file.status, file.value])

  if (now?.error !== undefined) {
    return (
      <Message>
        {t('file.failed', { error: now.error })}
        <Button variant="outline" size="sm" onClick={() => { setAttempt(attempt + 1) }}>{t('save.retry')}</Button>
      </Message>
    )
  }
  // Before the list was there, it only looked like one.
  if (note === undefined && list !== undefined) return <Message>{t('file.missing')}</Message>
  if (document === undefined || path === undefined || pictures === undefined) return <Message>{t('file.loading')}</Message>
  const open = openPage()
  return (
    <>
      <NoteView
        key={document.id}
        path={path}
        document={document}
        pictures={pictures}
        margins={margins}
        side={side}
        onSide={setSide}
        talking={talking}
        onRestore={isInTrash(path) ? () => { void restore(path) } : undefined}
        actions={open && (
          <button type="button" className="md-editor-icon" title={t('note.openPage')} aria-label={t('note.openPage')} onClick={() => { open(path) }}>
            <IconRightUpOutlineRegular size={16} />
          </button>
        )}
        t={t}
      />
      {failure !== undefined && (
        <Toast key={failure.id} text={failure.text} icon={<IconWarningOutlineRegular size={16} />} holdMs={6000} onDone={() => { setFailure(undefined) }} />
      )}
    </>
  )
}

export type NoteTabTitleInjected = Pick<NoteTabInjected, 'noteAt'> & {
  refresh: Library['refresh']
  readonly hooks: { readonly library: Library }
}

/** What the tab is called. Agents name the files of their notes, and those of the user's are named by date. */
export function NoteTabTitle({ useTabInfo, useLibrary, noteAt, refresh, t }: PropsRuntime<'sidebar.right.pane.tab.title'> & InjectFace<NoteTabTitleInjected> & PropsLocale<'agentNote'>) {
  const { tab } = useTabInfo()
  const { address } = tab.navigation
  // The list says whose note it is.
  useLibrary(state => state.list?.library)
  const note = noteAt(address)
  const lead = leadOf(tab.signal)
  const path = useSyncExternalStore(lead.subscribe, () => lead.pathOf(address))
  const title = useLibrary(titleIn(note?.isMine === true ? path ?? note.path : undefined))
  useMissing(note?.isMine === true ? title : tab.title, refresh)
  return <>{title === undefined ? tab.title : title || t('chat.untitled')}</>
}
