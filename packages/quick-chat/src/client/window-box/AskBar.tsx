/** The small bar beside what the user has selected in a tab of the right sidebar, to ask about that. */
import { useLayoutEffect, useRef } from 'react'
import { IconQuoteOutlineRegular, MenuSurface } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { Selected } from '../looking-at/piece.ts'
import type { TalkTranslate } from '../../../../agent-note/src/client/talk-locales.ts'
import { besideOf } from './beside.ts'
import { ownNow } from './own.ts'

export function AskBar({ selected, onAsk, t }: { selected: Selected; onAsk: () => void; t: TalkTranslate }) {
  const bar = useRef<HTMLDivElement>(null)
  // Each time it is drawn: the store says anew what is selected when that may have moved.
  useLayoutEffect(() => {
    const { style, offsetWidth: width, offsetHeight: height } = bar.current!
    const [at, page] = [selected.rect(), { width: innerWidth, height: innerHeight }]
    style.visibility = at === undefined ? 'hidden' : ''
    if (at === undefined) return
    const { left, top } = besideOf(at, (selected.scroller ?? selected.room)?.getBoundingClientRect() ?? new DOMRect(0, 0, page.width, page.height), { width, height }, page, ownNow()?.getBoundingClientRect())
    style.left = `${left}px`
    style.top = `${top}px`
  })
  return (
    // What is selected stays so while the user presses the button.
    <MenuSurface ref={bar} className="agent-note-ask" role="toolbar" aria-label={t('window.ask')} onMouseDown={(event) => { event.preventDefault() }}>
      <button type="button" tabIndex={-1} onClick={onAsk}><IconQuoteOutlineRegular size={14} />{t('window.ask')}</button>
    </MenuSurface>
  )
}
