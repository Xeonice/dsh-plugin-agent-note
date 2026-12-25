/** The column beside a note: comments on it, and what agents changed. */
import { useRef, type ReactNode } from 'react'
import { IconCloseOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { RemarksState } from 'dsh-plugin-md-editor/client'
import { CommentList } from '../../../../md-comments/src/shared-with-plugins/client/CommentList.tsx'
import type { MarginChange, MarginNow } from '../../both/contract.ts'
import { ChangeBar, ChangeList } from './ChangeList.tsx'
import { begun, type Draft } from '../begun.ts'
import type { Translate } from '../locales.ts'

export type Side = 'comments' | 'changes'

export function SidePane({ path, isEmpty, isRewritten, side, onSide, margin, remarks, ignored, draft, onDraft, onChange, onPoint, onRevert, onAccept, foot, t }: {
  path: string
  /** The note has no file, and gets none before it has text. */
  isEmpty: boolean
  /** Agents have written it in another way, and all it says and looks like is the same. */
  isRewritten: boolean
  side: Side
  onSide: (side: Side | undefined) => void
  margin: MarginNow
  remarks: RemarksState
  /** The comments that an agent has got and left without an answer. */
  ignored: readonly string[]
  draft: Draft | undefined
  onDraft: (draft: Draft | undefined) => void
  onChange: (change: MarginChange) => Promise<boolean>
  onPoint: (id: string) => void
  /** Take these changes back, or all of them. */
  onRevert: (ids?: readonly string[]) => void
  onAccept: () => void
  /** What there is to do with the comments that no conversation has got, or none has answered. */
  foot: ReactNode
  t: Translate
}) {
  const { threads } = margin
  const { changes } = remarks
  const tabs: { readonly id: Side; readonly count?: number }[] = [
    { id: 'comments', count: threads.filter(({ resolved }) => resolved !== true).length },
    ...changes.length > 0 || side === 'changes' ? [{ id: 'changes' as const, count: changes.length }] : [],
  ]
  const list = useRef<HTMLDivElement>(null)
  return (
    <aside className="md-comments-side agent-note-side" aria-label={t('side.label')}>
      <header>
        <div
          ref={list}
          role="tablist"
          onKeyDown={(event) => {
            const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
            const next = tabs[tabs.findIndex(({ id }) => id === side) + step]
            if (step === 0 || next === undefined) return
            event.preventDefault()
            onSide(next.id)
            list.current?.querySelector<HTMLElement>(`[data-side='${next.id}']`)?.focus()
          }}
        >
          {tabs.map(({ id, count }) => (
            <button key={id} type="button" role="tab" data-side={id} aria-selected={id === side} tabIndex={id === side ? 0 : -1} onClick={() => { onSide(id) }}>
              {t(`side.${id}`)}
              {count !== undefined && count > 0 && <b>{count}</b>}
            </button>
          ))}
        </div>
        <button type="button" className="md-editor-icon" title={t('side.close')} aria-label={t('side.close')} onClick={() => { onSide(undefined) }}>
          <IconCloseOutlineRegular size={16} />
        </button>
      </header>
      {side === 'comments' && <CommentList file={path} begun={begun} isEmpty={isEmpty} threads={threads} remarks={remarks} ignored={ignored} draft={draft} onDraft={onDraft} onChange={onChange} onPoint={onPoint} onRevert={onRevert} t={t} />}
      {side === 'changes' && <ChangeList remarks={remarks} onPoint={onPoint} onRevert={onRevert} t={t} />}
      {(changes.length > 0 || isRewritten) && <ChangeBar count={changes.length} onRevert={() => { onRevert() }} onAccept={onAccept} t={t} />}
      {side === 'comments' && foot}
    </aside>
  )
}
