/** A Markdown file of the workspace in the right sidebar, where dsh shows files, with the editor in place of its preview. */
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import type {} from '@deepseek-ai/dsh-api-workspace-files/client'
import type {} from '@deepseek-ai/dsh-client-resources/client'
import type { DocumentPreviewProps } from '@deepseek-ai/dsh-client-ui-sidebar-documentpreview/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { OpenDocument, OpenDocuments } from './document.ts'
import { DocumentView, Message, SaveStatus, useDocument } from './DocumentView.tsx'
import { filePictures, pathOf } from './files.ts'

export interface FileInjected {
  documents: OpenDocuments
}

/** dsh reloads by itself too, but right after it hears of a version, as it does with every save. */
const OWN_RELOAD_MS = 300

type FileViewProps = DocumentPreviewProps & InjectFace<FileInjected> & PropsLocale<'mdEditor'>

export function FileView({ documents, ...props }: FileViewProps) {
  const document = useDocument(documents, props.resourceAddress)
  const file = props.useResource<'file'>(props.resourceAddress)
  // Pictures are found beside the file, and only this knows where it is.
  if (document === undefined || (file.status === 'loading' && file.value === undefined)) return <Message>{props.t('file.loading')}</Message>
  return <OpenFile key={props.resourceAddress} document={document} {...props} />
}

function OpenFile({ document, resourceAddress, content, scrollportRef, useResource, t }: Omit<FileViewProps, 'documents'> & { document: OpenDocument }) {
  const file = useResource<'file'>(resourceAddress)
  // dsh does not say it of links, which it does not watch.
  const path = file.value?.absolutePath ?? pathOf(resourceAddress)
  const pictures = useMemo(() => filePictures(path), [path])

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

  return <DocumentView document={document} pictures={pictures} notice={document.readOnly ? t('file.outside') : undefined} scrollRef={scrollportRef} t={t} />
}

type FileStatusProps = PropsRuntime<'sidebar.right.tab.document.action'> & InjectFace<FileInjected> & PropsLocale<'mdEditor'>

/** Stands among dsh's own tools for the file. */
export function FileStatus({ documents, useTabInfo, t }: FileStatusProps) {
  const document = useDocument(documents, useTabInfo().tab.contentId)
  return document === undefined || document.readOnly ? null : <SaveStatus document={document} t={t} />
}
