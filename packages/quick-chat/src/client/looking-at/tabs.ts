/** The tabs of dsh's right sidebar, as they are on the page. dsh marks them alike beside the conversation, side by side, over the whole window and floating. */

const elementOf = (node: Node | null): Element | null => node instanceof Element ? node : node?.parentElement ?? null

/** The nearest element around something that a selector fits, itself included. */
export const around = (node: Node | null, selector: string): HTMLElement | undefined => elementOf(node)?.closest<HTMLElement>(selector) ?? undefined

const BODY = 'div[data-sidebar-right-tab]'

/** What the tab shows that something is in. */
export const tabAround = (node: Node | null): HTMLElement | undefined => around(node, BODY)

/** What a tab shows. Undefined while another one is in front of it. */
export const tabWith = (id: string, session: string): HTMLElement | undefined => document.querySelector<HTMLElement>(`[data-sidebar-right-session="${CSS.escape(session)}"] ${BODY}[data-sidebar-right-tab="${CSS.escape(id)}"]`) ?? undefined

export const sessionOf = (tab: Element): string | undefined => around(tab, '[data-sidebar-right-session]')?.dataset.sidebarRightSession

/** What it says on the tab. */
export function titleOf(tab: HTMLElement): string {
  const id = CSS.escape(tab.dataset.sidebarRightTab ?? '')
  return around(tab, '[data-sidebar-right-session]')?.querySelector(`span[data-sidebar-right-tab="${id}"]`)?.textContent?.trim() ?? ''
}

/** Whether something is ours and hangs over the page, as the box does. Whoever uses it is not done with what is under it. */
export const isOverPage = (target: Element): boolean => tabAround(target) === undefined && around(target, '[class*="agent-note-"]') !== undefined

export const isFloating = (tab: HTMLElement): boolean => around(tab, '[data-dockkit-float]') !== undefined
