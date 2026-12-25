/** A Markdown file of the workspace in the right sidebar, where dsh shows files, with the editor in place of its preview. */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type {} from '@deepseek-ai/dsh-api-workspace-files/client'
import type {} from '@deepseek-ai/dsh-client-resources/client'
import type { DocumentPreviewProps } from '@deepseek-ai/dsh-client-ui-sidebar-documentpreview/client'
import type { InjectFace, PropsLocale, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { OpenDocument, OpenDocuments } from './document.ts'
import { DocumentView, Message, SaveStatus, useDocument } from './DocumentView.tsx'
import { Remarks } from '../comments-and-changes/remarks.ts'
import { filePictures, pathOf } from './files.ts'

export interface FileInjected {
  documents: OpenDocuments
}

/** An open file, for the plugins that have something to show beside its text. */
export interface OpenFileOwner {
  /** What dsh calls the file in a tab. */
  readonly address: string
  /** Where it is. Not known yet of a link. */
  readonly path: string | undefined
  /** Saves it, and knows the version that is on the disk. */
  readonly document: OpenDocument
  /** Shows things in the text, and offers things to do with a part of it. */
  readonly remarks: Remarks
}

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface SlotMap {
    /** Beside the text of a file, or below it where there is no room. Takes no room itself. */
    'md-editor.file.side': { kind: 'list'; scope: 'session'; owner: OpenFileOwner }
    /** Among the tools for the file, after what says whether it is saved. */
    'md-editor.file.action': { kind: 'list'; scope: 'session'; owner: Pick<OpenFileOwner, 'address' | 'document'> }
  }
}

/** dsh reloads by itself too, but right after it hears of a version, as it does with every save. */
const OWN_RELOAD_MS = 300

type FileViewProps = DocumentPreviewProps & InjectFace<FileInjected> & PropsLocale<'mdEditor'> & PropsRenderSlots<'md-editor.file.side'>

export function FileView({ documents, ...props }: FileViewProps) {
  const document = useDocument(documents, props.resourceAddress)
  const file = props.useResource<'file'>(props.resourceAddress)
  // Pictures are found beside the file, and only this knows where it is.
  if (document === undefined || (file.status === 'loading' && file.value === undefined)) return <Message>{props.t('file.loading')}</Message>
  return <OpenFile key={props.resourceAddress} document={document} {...props} />
}

function OpenFile({ document, resourceAddress, content, scrollportRef, useResource, renderSlot, t }: Omit<FileViewProps, 'documents'> & { document: OpenDocument }) {
  const file = useResource<'file'>(resourceAddress)
  // dsh does not say it of links, which it does not watch.
  const path = file.value?.absolutePath ?? pathOf(resourceAddress)
  const pictures = useMemo(() => filePictures(path), [path])
  const [remarks] = useState(() => new Remarks())

  // dsh watches the file: a new version says when to look again, and its reload button asks to. After a lost connection
  // it sends the same version anew, which is the time to repeat a look that failed.
  // Of a file it can no longer read it keeps the last version, which says nothing.
  const version = file.status === 'live' ? file.value?.version : undefined
  const revision = content.kind === 'renderer' ? content.revision : undefined
  useEffect(() => { void document.sync(version) }, [document, file.status, file.value])
  useEffect(() => { void document.sync() }, [document, revision])

  // In return it wants to know which version is on screen, or it would announce our own saves as changes.
  const { phase } = useSyncExternalStore(document.subscribe, document.getSnapshot)
  const shown = document.version
  useEffect(() => {
    if (content.kind !== 'renderer' || phase === 'loading') return
    if (phase === 'ready' && shown !== undefined) content.loaded(shown)
    else content.failed()
  }, [content, phase, shown])

  // Whoever changed the file may have changed its pictures too, and the reload button is there for them as well.
  const { arrivals } = document
  const heardAt = useRef(0)
  const last = useRef({ revision, arrivals })
  useEffect(() => { heardAt.current = Date.now() }, [version, shown])
  useEffect(() => {
    const isAsked = last.current.revision !== revision && Date.now() - heardAt.current > OWN_RELOAD_MS
    if (isAsked || last.current.arrivals !== arrivals) pictures.refresh()
    last.current = { revision, arrivals }
  }, [revision, arrivals])

  return (
    <div className="md-editor-file">
      <DocumentView document={document} pictures={pictures} remarks={remarks} notice={document.readOnly ? t('file.outside') : undefined} scrollRef={scrollportRef} t={t} />
      {renderSlot('md-editor.file.side', { address: resourceAddress, path, document, remarks })}
    </div>
  )
}

type FileStatusProps = PropsRuntime<'sidebar.right.tab.document.action'> & InjectFace<FileInjected> & PropsLocale<'mdEditor'> & PropsRenderSlots<'md-editor.file.action'>

/** Stands among dsh's own tools for the file. */
export function FileStatus({ documents, useTabInfo, renderSlot, t }: FileStatusProps) {
  const address = useTabInfo().tab.contentId
  const document = useDocument(documents, address)
  return address === undefined || document === undefined || document.readOnly ? null : <><SaveStatus document={document} t={t} />{renderSlot('md-editor.file.action', { address, document })}</>
}
