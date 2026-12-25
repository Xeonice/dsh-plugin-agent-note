/** What agents changed in a note since the user last looked, place by place. */
import { useEffect, useRef } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { RemarksState, TextChange } from 'dsh-plugin-md-editor/client'
import { Action } from '../../../../md-comments/src/shared-with-plugins/client/CommentList.tsx'
import { UNDO } from '../../../../md-comments/src/shared-with-plugins/client/icons.tsx'
import type { Translate } from '../locales.ts'

export function ChangeList({ remarks: { changes, active }, onPoint, onRevert, t }: {
  remarks: RemarksState
  onPoint: (id: string) => void
  onRevert: (ids: readonly string[]) => void
  t: Translate
}) {
  return (
    <div className="md-comments-cards">
      {changes.length === 0 && <p className="md-comments-empty">{t('change.none')}</p>}
      {changes.map(change => (
        <ChangeCard key={change.id} change={change} active={change.id === active} onPoint={() => { onPoint(change.id) }} onRevert={() => { onRevert([change.id]) }} t={t} />
      ))}
    </div>
  )
}

function ChangeCard({ change: { heading, removed, added, restyled }, active, onPoint, onRevert, t }: {
  change: TextChange; active: boolean; onPoint: () => void; onRevert: () => void; t: Translate
}) {
  const card = useRef<HTMLElement>(null)
  useEffect(() => { if (active) card.current?.scrollIntoView({ block: 'nearest' }) }, [active])
  return (
    <article ref={card} className="md-comments-card" data-active={active ? '' : undefined} onClick={onPoint}>
      <header className="agent-note-change">
        <small>{heading}</small>
        <Action icon={UNDO} label={t('change.revert')} onClick={onRevert} />
      </header>
      {removed === added ? <p>{added}</p> : <p>{removed !== '' && <del>{removed}</del>}{removed !== '' && added !== '' && ' '}{added !== '' && <ins>{added}</ins>}</p>}
      {restyled && <footer><small>{t('change.format')}</small></footer>}
    </article>
  )
}

/** What to do about all of them. Without any, there is still something to have seen. */
export function ChangeBar({ count, onRevert, onAccept, t }: { count: number; onRevert: () => void; onAccept: () => void; t: Translate }) {
  return (
    <div className="agent-note-bar">
      <span>{count === 0 ? t('change.notation') : t('change.count', { count })}</span>
      {count > 0 && <Action icon={UNDO} label={t('change.revertAll')} onClick={onRevert} />}
      <Button size="sm" variant="outline" onClick={onAccept}>{t('change.accept')}</Button>
    </div>
  )
}
