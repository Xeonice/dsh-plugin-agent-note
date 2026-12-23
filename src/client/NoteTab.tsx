/** The right sidebar tab: an agent's note beside the conversation it belongs to. */
import { useEffect, useMemo, useState } from 'react'
import { Button, IconRightUpOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-api-workspace-files/client'
import type {} from '@deepseek-ai/dsh-client-resources/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import { parseNoteAddress } from './address.ts'
import type { NoteDocuments } from './document.ts'
import type { NotePictures } from './editor/pictures.ts'
import { Message, NoteView, useNoteDocument } from './NoteView.tsx'

export interface NoteTabInjected {
  documents: NoteDocuments
  picturesOf: (path: string) => NotePictures
  locate: (sessionId: string, path: string) => Promise<string>
  /** Show a note in the notes page; undefined where dsh has no room for one. */
  openPage: () => ((path: string) => void) | undefined
}

type NoteTabProps = PropsRuntime<'sidebar.right.pane.tab'> & InjectFace<NoteTabInjected> & PropsLocale<'agentNote'>

export function NoteTab({ useTabInfo, useResource, documents, picturesOf, locate, openPage, t }: NoteTabProps) {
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
  const document = useNoteDocument(documents, path)
  const pictures = useMemo(() => path === undefined ? undefined : picturesOf(path), [path, picturesOf])

  // The Host watches the file for every viewer of this address; its version says when to look again.
  const file = useResource<'file'>(address)
  const version = file.value?.version
  useEffect(() => { void document?.sync(version) }, [document, file.status, version])

  if (answer?.error !== undefined) {
    return (
      <Message>
        {t('note.failed', { error: answer.error })}
        <Button variant="outline" size="sm" onClick={() => { setAttempt(attempt + 1) }}>{t('save.retry')}</Button>
      </Message>
    )
  }
  if (document === undefined || path === undefined || pictures === undefined) return <Message>{t('note.loading')}</Message>
  const open = openPage()
  return (
    <NoteView
      key={path}
      document={document}
      pictures={pictures}
      actions={open && (
        <button type="button" className="agent-note-icon" title={t('note.openPage')} aria-label={t('note.openPage')} onClick={() => { open(path) }}>
          <IconRightUpOutlineRegular size={16} />
        </button>
      )}
      t={t}
    />
  )
}
