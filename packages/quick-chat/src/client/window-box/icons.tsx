/** Icons of what is in the box over the window: files have those of dsh, in their own colours. */
import { useState, type ReactNode } from 'react'
import { FileTypeIcon, IconFlatListOutlineRegular, IconGlobeOutlineRegular, IconQuoteOutlineRegular, IconTerminalOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { COMMENT } from '../../../../md-comments/src/shared-with-plugins/client/icons.tsx'
import { sourceOf, type Thing } from './gathered.ts'
import { fileUrl, isPicture } from './pictures.ts'

const SIZE = 14

export function iconOf(thing: Thing | 'comments' | 'pieces'): ReactNode {
  if (thing === 'comments') return COMMENT
  if (thing === 'pieces') return <IconFlatListOutlineRegular size={SIZE} />
  if (thing.kind === 'file' && isPicture(thing.path)) return <Picture key={thing.path} path={thing.path} />
  const source = sourceOf(thing)
  switch (source.kind) {
    case 'file': return <FileIcon path={source.path} />
    case 'site': return <IconGlobeOutlineRegular size={SIZE} />
    case 'conversation': return <IconQuoteOutlineRegular size={SIZE} />
    case 'other': return <IconTerminalOutlineRegular size={SIZE} />
  }
}

/** An icon right in the button gets the colour of the box. */
const FileIcon = ({ path }: { path: string }) => <i className="quick-chat-file-icon"><FileTypeIcon path={path} size={SIZE} /></i>

function Picture({ path }: { path: string }) {
  const [isBroken, setBroken] = useState(false)
  return isBroken ? <FileIcon path={path} /> : <img className="quick-chat-picture" src={fileUrl(path)} alt="" onError={() => { setBroken(true) }} />
}
