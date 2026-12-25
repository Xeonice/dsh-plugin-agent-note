/** Above the text of a file: asks whether the comments that were made on another path are about this one. */
import { useState } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { FileChange, Stray } from '../../both/contract.ts'
import { dropRestOfClicks } from './clicks.ts'
import type { Translate } from '../locales.ts'

export function StrayBar({ stray: { from, name, count, isGone }, onChange, t }: {
  stray: Stray
  onChange: (change: FileChange) => Promise<boolean>
  t: Translate
}) {
  const [isBusy, setIsBusy] = useState(false)
  const answer = (kind: 'attach' | 'refuse'): void => {
    setIsBusy(true)
    void onChange({ kind, from }).finally(() => { setIsBusy(false) })
  }
  return (
    <div className="md-comments-stray" role="status" onClick={dropRestOfClicks}>
      <span>
        <b>{t(isGone ? 'stray.gone' : 'stray.replaced', { name })}</b>
        {t('stray.ask', { count })}
      </span>
      <Button variant="primary" size="sm" disabled={isBusy} onClick={() => { answer('attach') }}>{t('stray.attach')}</Button>
      <Button variant="ghost" size="sm" disabled={isBusy} onClick={() => { answer('refuse') }}>{t('stray.refuse')}</Button>
    </div>
  )
}
