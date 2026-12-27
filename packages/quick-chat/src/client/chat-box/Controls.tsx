/** What the box adds to dsh's message field, and what it takes away from it. Nothing where that is not in the box. */
import { useContext, useLayoutEffect } from 'react'
import type { PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { InField } from './desk.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface SlotMap {
    /** What dsh, or another plugin, shows of the files in its message field. It is drawn as before wherever that field is not in the box. */
    'quick-chat.attachments': { kind: 'single'; scope: 'session-maybe'; owner: SlotMap['conversation.input.attachments']['owner'] }
  }
}

export function Controls({ useSession }: PropsRuntime<'conversation.input.left'>) {
  const desk = useContext(InField)
  const isOpen = useSession(({ openState }) => openState === 'open')
  const onField = desk?.onField
  // In time for the first picture of it.
  useLayoutEffect(() => {
    if (onField === undefined || !isOpen) return
    onField(true)
    return () => { onField(false) }
  }, [onField, isOpen])
  return <>{desk?.controls}</>
}

type AttachmentsProps = PropsRuntime<'conversation.input.attachments'> & PropsRenderSlots<'quick-chat.attachments'>

/** The box has all that goes along in one line. dsh's cards would take several, and what draws them takes every file that is dropped on the page. */
export function Attachments({ renderSlot, attachments, canAcceptDrop, onAddFiles, onRemoveAttachment, uploads, onRetryFile, uploadFailureText, dropLimits }: AttachmentsProps) {
  if (useContext(InField) !== undefined) return null
  return <>{renderSlot('quick-chat.attachments', { attachments, canAcceptDrop, onAddFiles, onRemoveAttachment, uploads, onRetryFile, uploadFailureText, dropLimits })}</>
}
