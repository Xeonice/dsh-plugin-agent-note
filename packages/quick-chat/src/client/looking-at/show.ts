/** Opens the file that something is from, at the place where it is. */
import { bringOut } from './bring-out.ts'
import { placesOf, rangeAt } from './find-again.ts'
import type { Sidebar } from './in-front.ts'
import type { Piece } from './piece.ts'
import { isOverPage, tabWith } from './tabs.ts'
import { scrollerOf } from './viewers/viewer.ts'

/** How often to look, how many times until it has to be there, and how many more: what is above it can still grow, and dsh goes back to where the user was. */
const PAUSE = 100
const TRIES = 60
const MORE = 15

let looking: AbortController | undefined

/**
 * @param piece - a file as a whole has neither a text nor a place in it. Nothing happens for what is from no file.
 * @param box - what covers the page, at the time it is asked for.
 * @param onFound - gets the words of the piece once they are on the page.
 */
export function show(piece: Pick<Piece, 'origin'> & Partial<Piece>, { sidebarRight }: Pick<Sidebar, 'sidebarRight'>, box: () => DOMRect | undefined, onFound: (range: Range) => void): void {
  const session = sidebarRight.mounted.getSnapshot()
  const { origin, where } = piece
  if (origin.kind !== 'file' || session === undefined) return
  // dsh goes to a line by itself in the viewers that have lines.
  sidebarRight.openResource(origin.address, where?.kind === 'lines' && where.isAbout !== true ? { params: { line: where.from } } : {})
  looking?.abort()
  // Cells are painted, and dsh lets nobody go to one.
  if (where === undefined || where.kind === 'cells') return
  const mine = looking = new AbortController()
  // From then on the user looks for it themselves, or at something else.
  const leave = ({ target }: Event): void => { if (target instanceof Element && !isOverPage(target)) mine.abort() }
  for (const type of ['pointerdown', 'wheel', 'keydown'] as const) addEventListener(type, leave, { capture: true, passive: true, signal: mine.signal })
  void goTo(piece, () => { const tab = sidebarRight.active(); return tab?.contentId === origin.address ? tabWith(tab.id, session) : undefined }, box, onFound, mine.signal)
}

async function goTo({ text, where }: Pick<Partial<Piece>, 'text' | 'where'>, tabNow: () => HTMLElement | undefined, box: () => DOMRect | undefined, onFound: (range: Range) => void, signal: AbortSignal): Promise<void> {
  // Of what goes over several pages, no more than that has to be on the first.
  const beginning = where?.kind === 'pages' && where.from < where.to ? text?.split('\n', 1)[0] : text
  for (let left = TRIES, isThere = false; left > 0; left--) {
    await new Promise((resolve) => { setTimeout(resolve, PAUSE) })
    if (signal.aborted) return
    const tab = tabNow()
    const page = where?.kind === 'pages' ? tab?.querySelector(`[data-pdf-page="${where.from}"]`) ?? undefined : undefined
    const words = tab && wordsIn(page ?? tab, beginning, where)
    const found = words ?? page
    if (found === undefined) continue
    bringOut({ rect: () => found.getBoundingClientRect(), scroller: scrollerOf(found instanceof Range ? found.startContainer.parentElement : found) }, box())
    // The words of a page are only there once the page is in sight.
    if (words === undefined || isThere) continue
    isThere = true
    left = MORE
    // It can also be the heading they were under, when they are gone.
    if (placesOf(beginning ?? '', words.toString()).length > 0) onFound(words)
  }
}

function wordsIn(whole: Element, text: string | undefined, where: Piece['where']): Range | undefined {
  const lines = where?.kind === 'lines' && where.isAbout !== true ? whole.querySelector('[data-code-block-content] pre, [data-textpreview-plain]') : null
  const element = lines ?? whole.querySelector('[data-document-markdown], .tiptap') ?? whole
  const all = element.textContent
  const first = lines === null || where?.kind !== 'lines' ? 0 : startOf(where.from, all)
  const place = placesOf(text ?? '', all).find(({ from }) => from >= first)
  const heading = where?.kind !== 'heading' ? undefined : [...element.querySelectorAll('h1, h2, h3, h4, h5, h6')].find(({ textContent }) => textContent.trim() === where.heading)
  if (place !== undefined) return rangeAt(place, element)
  if (heading === undefined) return undefined
  const range = document.createRange()
  range.selectNodeContents(heading)
  return range
}

/** Where a line begins. */
const startOf = (line: number, all: string): number => all.split('\n').slice(0, line - 1).join('\n').length
