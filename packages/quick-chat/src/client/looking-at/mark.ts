/**
 * Keeps a colour on what the user asks about, for as long as they do. The browser paints it, so nothing changes on the page.
 * The colour itself is in `mark.css`.
 */
import { placesOf, rangeAt } from './find-again.ts'
import { around, sessionOf, tabAround } from './tabs.ts'
import { before } from './viewers/viewer.ts'

const NAME = 'agent-note-picked'
/** The page can change all the time, as it does while an agent writes. */
const PAUSE = 200

interface Mark {
  range: Range
  readonly text: string
  /** Where it is to be found once dsh has drawn it anew: when it colours the code, or the user comes back to the tab. */
  readonly root: string | undefined
  readonly from: number
}

const marks = new Map<string, readonly Mark[]>()
let timer: number | undefined
let redrawn: MutationObserver | undefined

/** @param id - what to take it away by. */
export function mark(id: string, ranges: readonly Range[]): void {
  // Without this nothing is lost but the colour.
  if (!('highlights' in CSS)) return
  marks.set(id, ranges.map(markOf))
  paint()
  redrawn ??= new MutationObserver(() => { timer ??= window.setTimeout(renew, PAUSE) })
  redrawn.observe(document.body, { childList: true, characterData: true, subtree: true })
}

export function unmark(id: string): void {
  if (!marks.delete(id)) return
  paint()
  if (marks.size === 0) redrawn?.disconnect()
}

function paint(): void {
  CSS.highlights.set(NAME, new Highlight(...[...marks.values()].flat().map(({ range }) => range)))
}

function markOf(range: Range): Mark {
  const root = rootOf(range.commonAncestorContainer)
  const element = root === undefined ? null : document.querySelector(root)
  const isIn = element?.contains(range.startContainer) === true
  return { range, text: range.toString(), root: isIn ? root : undefined, from: isIn ? before(range, element).toString().length : 0 }
}

/** What to look in for something. The same words can be in many places, so it is as little as can be told. */
function rootOf(node: Node): string | undefined {
  const quoted = (value: string | undefined): string => `"${CSS.escape(value ?? '')}"`
  const file = around(node, '[data-textpreview-url]')
  if (file !== undefined) {
    const page = around(node, '[data-pdf-page]')?.dataset.pdfPage
    return `[data-textpreview-url=${quoted(file.dataset.textpreviewUrl)}] ${page === undefined ? '[data-textpreview-body]' : `[data-pdf-page=${quoted(page)}]`}`
  }
  const tab = tabAround(node)
  if (tab !== undefined) return `[data-sidebar-right-session=${quoted(sessionOf(tab))}] div[data-sidebar-right-tab=${quoted(tab.dataset.sidebarRightTab)}]`
  const conversation = around(node, '[data-conversation-session]')
  return conversation && `[data-conversation-session=${quoted(conversation.dataset.conversationSession)}]`
}

/** What is taken off the page leaves nothing in its range. */
function renew(): void {
  timer = undefined
  const lost = [...marks.values()].flat().filter(({ range, text }) => range.toString() !== text)
  for (const mark of lost) {
    const element = mark.root === undefined ? null : document.querySelector(mark.root)
    if (element === null) continue
    const places = placesOf(mark.text, element.textContent)
    const place = places.find(({ from }) => from === mark.from) ?? (places.length === 1 ? places[0] : undefined)
    mark.range = (place && rangeAt(place, element)) ?? mark.range
  }
  if (lost.length > 0) paint()
}
