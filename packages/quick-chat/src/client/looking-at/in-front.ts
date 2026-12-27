/** What dsh's right sidebar shows right now, as a whole. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import { parseFileAddress } from '@deepseek-ai/dsh-util-workspace-path'
import { fileAt, type Files } from './files.ts'
import type { InFront } from './piece.ts'
import { isFloating, tabWith } from './tabs.ts'

/** The parts of dsh that show files and know them. A context with `sidebarRight`, `resources` and `sessions` is one. */
export interface Sidebar extends Files {
  readonly sidebarRight: Pick<Context['sidebarRight'], 'active' | 'isExpanded' | 'mounted' | 'openResource'>
}

/** A tab with a file or a website in it. */
export interface FrontTab {
  /** Another one each time something is opened, also when it is the same. */
  readonly id: string
  /** Undefined as long as nobody knows where that is. */
  readonly thing: InFront | undefined
  /** What the tab shows. */
  readonly body: HTMLElement
}

/** Undefined when it is something else than a file or a website, or the sidebar is closed. */
export function tabInFront(dsh: Sidebar): FrontTab | undefined {
  const [tab, session] = [dsh.sidebarRight.active(), dsh.sidebarRight.mounted.getSnapshot()]
  const body = tab && session && tabWith(tab.id, session)
  if (tab === undefined || !body || !(dsh.sidebarRight.isExpanded() || isFloating(body))) return undefined
  const isSiteTab = tab.kind === 'browser'
  if (!isSiteTab && parseFileAddress(tab.contentId) === undefined) return undefined
  return { id: body.dataset.sidebarRightOccurrence ?? `${session}/${tab.id}/${tab.contentId}`, thing: isSiteTab ? siteIn(body) : fileAt(tab.contentId, dsh), body }
}

const isSite = (url: string): boolean => /^https?:\/\/\S+$/.test(url)

/** The desktop app shows it in an element of its own, which knows where the user has gone from there. */
interface Frame extends HTMLElement {
  readonly src: string
  getURL?(): string
}

/** What is open in there, once it says so. */
function openIn(frame: Frame): string | undefined {
  try {
    const url = frame.getURL?.() ?? frame.src
    return isSite(url) ? url : undefined
  } catch {
    // It says nothing before it is ready.
    return undefined
  }
}

/** The tab itself is only called after what was opened in it first, and the address bar can say what the user is about to open. */
function siteIn(tab: HTMLElement): InFront | undefined {
  const bar = tab.querySelector<HTMLInputElement>('form input')
  // Then it says beside it that this is not where the user is any more.
  const isOld = bar?.nextElementSibling instanceof HTMLSpanElement
  if (bar === null || isOld) return undefined
  const frame = tab.querySelector<Frame>('[data-sidebar-browser-frame]')
  // Without one, nothing was opened yet, or dsh has put it aside and says in its place what it was.
  const url = frame === null ? tab.querySelector('section > p:last-of-type')?.textContent ?? '' : openIn(frame) ?? bar.value
  return isSite(url) ? { kind: 'site', url } : undefined
}
