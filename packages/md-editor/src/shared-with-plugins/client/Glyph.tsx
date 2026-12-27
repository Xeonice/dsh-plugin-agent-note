/** The look of dsh's icons, for a plugin that draws its own. */

/** For what dsh has no icon, drawn on its 16px grid. */
export function Glyph({ draw }: { draw: string }) {
  return (
    <svg width={16} height={16} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={draw} />
    </svg>
  )
}
