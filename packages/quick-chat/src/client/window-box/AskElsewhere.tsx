/** "Ask about this" where something else has its own bar for selected text: in our editor, and in dsh's conversations. */
import { useEffect, useRef } from 'react'
import { IconQuoteOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type {} from 'dsh-plugin-md-editor/client'
import type { Piece } from '../looking-at/piece.ts'
import type { MarkdownFile } from './comments.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface SlotMap {
    /** That of dsh's plugin for quotes, beside its own button. A dsh without it has no such bar. */
    'conversation.chat.selection-actions': {
      kind: 'list'
      scope: 'session'
      owner: {
        /** Null when it is not selected any more. */
        readonly readText: () => string | null
        readonly dismiss: () => void
      }
    }
  }
}

export interface AskInEditorInjected {
  /** Ask about what is selected on the page right now. */
  readonly ask: (piece: Piece) => void
  /** @returns what says that it is not on the screen any more. */
  readonly onShown: (file: MarkdownFile) => () => void
}

type InEditorProps = PropsRuntime<'md-editor.file.side'> & InjectFace<AskInEditorInjected> & PropsLocale<'agentNote'>

/** The editor has a place for the button itself. This also says which Markdown file is on the screen, as nobody else knows that. */
export function AskInEditor({ address, path, remarks, ask, onShown, t }: InEditorProps) {
  const speak = useRef(t)
  speak.current = t
  useEffect(() => {
    if (path === undefined) return
    return remarks.offer({
      id: 'agent-note.ask',
      // Behind the comments, as in notes. Those come later, once their file is read.
      order: 1,
      label: () => speak.current('window.ask'),
      icon: <IconQuoteOutlineRegular size={16} />,
      run: ({ exact, heading }) => { ask({ origin: { kind: 'file', path, address }, text: exact, ...heading === undefined ? {} : { where: { kind: 'heading', heading } } }) },
    })
  }, [remarks, address, path, ask])
  const sign = useRef<HTMLElement>(null)
  useEffect(() => {
    if (path === undefined) return
    let leave: (() => void) | undefined
    // dsh keeps a tab as it is when the sidebar is closed, and only has it beside the window.
    const observer = new IntersectionObserver((entries) => {
      const isInSight = entries.at(-1)!.isIntersecting
      if (!isInSight) leave?.()
      leave = isInSight ? leave ?? onShown({ address, path }) : undefined
    })
    observer.observe(sign.current!)
    return () => {
      observer.disconnect()
      leave?.()
    }
  }, [address, path, onShown])
  return <i ref={sign} className="agent-note-in-sight" />
}

export interface AskInConversationInjected {
  readonly ask: (piece: Piece) => void
  readonly titleOf: (session: SessionId) => string
}

type InConversationProps = PropsRuntime<'conversation.chat.selection-actions'> & InjectFace<AskInConversationInjected> & PropsLocale<'agentNote'>

export function AskInConversation({ sessionId, readText, dismiss, ask, titleOf, t }: InConversationProps) {
  return (
    <button
      type="button"
      className="agent-note-ask-too"
      // The browser would take back the selection.
      onPointerDown={(event) => { event.preventDefault() }}
      onClick={() => {
        const text = readText()
        if (text !== null) ask({ origin: { kind: 'conversation', session: sessionId, title: titleOf(sessionId) }, text })
        dismiss()
      }}
    >
      {t('window.ask')}
    </button>
  )
}
