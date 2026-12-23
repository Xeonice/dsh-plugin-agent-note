/** Pictograms of the toolbar and the `/` menu. */
import type { ReactNode } from 'react'
import { IconChecklistOutlineRegular, IconQuoteOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { EditorKey } from '../locales.ts'

const ICONS: Partial<Record<EditorKey, ReactNode>> = {
  'style.heading1': <b>H1</b>,
  'style.heading2': <b>H2</b>,
  'style.heading3': <b>H3</b>,
  'style.text': <Glyph draw="M3.5 5V3.5h9V5M8 3.5v9M6.5 12.5h3" />,
  'style.quote': <IconQuoteOutlineRegular size={16} />,
  'style.code': <Glyph draw="M2 3h12v10H2zM6.5 6l-2 2 2 2M9.5 6l2 2-2 2" />,
  'tool.tasks': <IconChecklistOutlineRegular size={16} />,
  'tool.bullets': <Glyph draw="M6 4h8M6 8h8M6 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01" />,
  'tool.numbers': <Glyph draw="M7 4h7M7 8h7M7 12h7M2 2.8l1-.6v3.6M2 9.8c.3-.9 1.9-.8 1.9.2 0 .8-1.9 1.4-1.9 2.4H4" />,
  'tool.table': <Glyph draw="M2 3.5h12v9H2zM2 6.5h12M6 3.5v9M10 3.5v9" />,
  'tool.image': <Glyph draw="M2 3h12v10H2zM2 11l3.5-3.5L9 11M8 10l2.5-2.5L14 11M10.8 5.4h.01" />,
  'tool.divider': <Glyph draw="M2 8h12M5 4h6M5 12h6" />,
}

export function BlockIcon({ id }: { id: EditorKey }) {
  return ICONS[id]
}

/** For what dsh has no icon, drawn on its 16px grid. */
export function Glyph({ draw }: { draw: string }) {
  return (
    <svg width={16} height={16} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={draw} />
    </svg>
  )
}
