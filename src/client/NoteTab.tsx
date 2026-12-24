/** The right sidebar tab: an agent's note beside the conversation it belongs to. */
import { useEffect, useMemo, useState } from 'react'
import { Button, IconRightUpOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-api-workspace-files/client'
import type {} from '@deepseek-ai/dsh-client-resources/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import { Message, useDocument, type OpenDocuments, type Pictures } from 'dsh-plugin-md-editor/client'
import { parseNoteAddress } from './address.ts'
import type { NoteApi } from './io.ts'
import { NoteView } from './NoteView.tsx'
import type { Side } from './SidePane.tsx'
import type { TalkSource } from './talk.ts'
import { talkingBeside } from './talking.tsx'

export interface NoteTabInjected {
  documents: OpenDocuments
  picturesOf: (path: () => string) => Pictures
  locate: (sessionId: string, path: string) => Promise<string>
  margins: Pick<NoteApi, 'margin' | 'changeMargin' | 'follow'>
  /** Show a note in the notes page; undefined where dsh has no room for one. */
  openPage: () => ((path: string) => void) | undefined
  readonly hooks: { readonly talk: TalkSource }
}

/** What was shown beside each note when the user last saw its tab. */
const sides = new Map<string, Side | undefined>()

type NoteTabProps = PropsRuntime<'sidebar.right.pane.tab'> & InjectFace<NoteTabInjected> & PropsLocale<'agentNote'>

export function NoteTab({ useTabInfo, useResource, documents, picturesOf, locate, margins, openPage, useTalk, t }: NoteTabProps) {
  const address = useTabInfo().tab.navigation.address
  const note = useMemo(() => parseNoteAddress(address), [address])
  const [located, setLocated] = useState<{ readonly address: string; readonly path?: string; readonly error?: string }>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (note === undefined) return
    let current = true
    locate(note.sessionId, note.path).then(
      (path) => { if (current) setLocated({ address, path }) },
      (error: unknown) => { if (current) setLocated({ address, error: error instanceof Error ? error.message : String(error) }) },
    )
    return () => { current = false }
  }, [address, attempt, locate, note])
  const answer = located?.address === address ? located : undefined
  const path = answer?.path
  const document = useDocument(documents, path)
  const pictures = useMemo(() => path === undefined ? undefined : picturesOf(() => path), [path, picturesOf])

  const [side, setSide] = useState(() => sides.get(address))
  useEffect(() => { sides.set(address, side) }, [address, side])
  const talk = useTalk(state => state)
  const talking = useMemo(() => note === undefined || talk === undefined ? undefined : talkingBeside(talk, note.sessionId, t), [note, talk, t])

  // The Host watches the file for every viewer of this address; its version says when to look again.
  // Of a file it can no longer read it keeps the last version, which says nothing.
  const file = useResource<'file'>(address)
  const version = file.status === 'live' ? file.value?.version : undefined
  useEffect(() => { void document?.sync(version) }, [document, file.status, file.value])

  if (answer?.error !== undefined) {
    return (
      <Message>
        {t('file.failed', { error: answer.error })}
        <Button variant="outline" size="sm" onClick={() => { setAttempt(attempt + 1) }}>{t('save.retry')}</Button>
      </Message>
    )
  }
  if (document === undefined || path === undefined || pictures === undefined) return <Message>{t('file.loading')}</Message>
  const open = openPage()
  return (
    <NoteView
      key={path}
      path={path}
      document={document}
      pictures={pictures}
      margins={margins}
      side={side}
      onSide={setSide}
      talking={talking}
      actions={open && (
        <button type="button" className="md-editor-icon" title={t('note.openPage')} aria-label={t('note.openPage')} onClick={() => { open(path) }}>
          <IconRightUpOutlineRegular size={16} />
        </button>
      )}
      t={t}
    />
  )
}
