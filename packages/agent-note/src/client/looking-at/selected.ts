/** What the user has selected in the tabs of dsh's right sidebar, once they are done with that. */
import { Store } from '../../../../md-comments/src/shared-with-plugins/client/store.ts'
import { fileAt, fileOf, type Files } from './files.ts'
import type { Origin, Selected } from './piece.ts'
import { around, isOverPage, sessionOf, tabAround, titleOf } from './tabs.ts'
import { code } from './viewers/code.ts'
import { diff } from './viewers/diff.ts'
import { markdown } from './viewers/markdown.ts'
import { pageText } from './viewers/page-text.ts'
import { pages } from './viewers/pages.ts'
import { plainText } from './viewers/plain-text.ts'
import { sheet } from './viewers/sheet.ts'
import { source } from './viewers/source.ts'
import { terminal } from './viewers/terminal.ts'
import { chosenIn, type Found, type PaintedViewer, type Viewer } from './viewers/viewer.ts'

/** Whatever is inside another comes first. The last one takes what is left. */
const VIEWERS: readonly Viewer[] = [source, code, plainText, markdown, pages, diff, pageText]
const PAINTED: readonly PaintedViewer[] = [sheet, terminal]

/** Where people write, and what has its own way to ask: conversations, our editor and notes. */
const NOT_HERE = 'input, textarea, [contenteditable="true"], [data-conversation-content], .tiptap, [class*="md-editor"], [class*="md-comments-"], [class*="agent-note-"]'

/** On the page while the user selects something with the pointer. What hangs over that lets the pointer through, or the selection would go on in there. */
const SELECTING = 'data-agent-note-selecting'

/** Selections made without the pointer have no end that could be waited for. */
const PAUSE = 150

export class SelectedStore extends Store<Selected | undefined> {
  readonly #files: Files
  /** Where the user was last. Only this says whether they mean what is painted there, as that stays selected when they go on elsewhere. */
  #at: Element | undefined
  #isDragging = false
  /** What was done with, until the user selects something else. */
  #settled: string | undefined
  #timer: number | undefined

  constructor(files: Files) {
    super(undefined)
    this.#files = files
  }

  /** Follow the page. @returns stops that. */
  watch(): () => void {
    const stop = new AbortController()
    const on = <K extends keyof DocumentEventMap>(type: K, listener: (event: DocumentEventMap[K]) => void): void => {
      document.addEventListener(type, listener, { capture: true, passive: true, signal: stop.signal })
    }
    on('pointerdown', ({ target, button }) => {
      if (button !== 0 || !(target instanceof Element) || isOverPage(target)) return
      this.#at = target
      this.#drag(true)
      this.#settled = undefined
      this.#show(undefined)
    })
    const release = (): void => {
      if (!this.#isDragging) return
      this.#drag(false)
      // A click on what is selected takes that back only after this.
      this.#readIn(0)
    }
    on('pointerup', release)
    on('pointercancel', release)
    on('keyup', ({ target }) => {
      if (!(target instanceof Element) || isOverPage(target)) return
      this.#at = target
      this.#readIn(PAUSE)
    })
    on('selectionchange', () => { this.#readIn(PAUSE) })
    const move = (): void => { requestAnimationFrame(() => { const now = this.getSnapshot(); if (now !== undefined) this.set({ ...now }) }) }
    on('scroll', move)
    addEventListener('resize', move, { signal: stop.signal })
    return () => {
      stop.abort()
      this.#drag(false)
      clearTimeout(this.#timer)
      this.#show(undefined)
    }
  }

  /** The user has done something with it, or does not want to. */
  clear(): void {
    this.#settled = JSON.stringify(this.getSnapshot()?.piece)
    this.#show(undefined)
  }

  #drag(isDragging: boolean): void {
    this.#isDragging = isDragging
    document.documentElement.toggleAttribute(SELECTING, isDragging)
  }

  #readIn(pause: number): void {
    clearTimeout(this.#timer)
    this.#timer = window.setTimeout(() => {
      if (this.#isDragging) return
      const selected = selectedAt(this.#at, this.#files)
      const isSettled = selected !== undefined && JSON.stringify(selected.piece) === this.#settled
      if (!isSettled) this.#settled = undefined
      this.#show(isSettled ? undefined : selected)
    }, pause)
  }

  #show(selected: Selected | undefined): void {
    if (selected !== this.getSnapshot()) this.set(selected)
  }
}

/** @param at - where the user was last. */
function selectedAt(at: Element | undefined, files: Files): Selected | undefined {
  for (const { root, read } of PAINTED) {
    const element = at && around(at, root)
    if (element !== undefined) return selectedFrom(element, read(element), files)
  }
  const selection = getSelection()
  if (selection === null || selection.isCollapsed || around(selection.anchorNode, NOT_HERE) !== undefined) return undefined
  for (const { root, read } of VIEWERS) {
    const element = around(selection.anchorNode, root)
    if (element !== undefined) return selectedFrom(element, read(element, chosenIn(selection, element)), files)
  }
  return undefined
}

function selectedFrom(element: Element, found: Found | undefined, files: Files): Selected | undefined {
  const tab = tabAround(element)
  if (found === undefined || tab === undefined) return undefined
  const { text, where, file, rect, ranges, scroller } = found
  return { piece: { origin: originOf(tab, file, files), text, ...where === undefined ? {} : { where } }, rect, ranges, scroller }
}

/** @param file - the one it is from, as the viewer has it, when that is not the one the tab is of. */
function originOf(tab: HTMLElement, file: string | undefined, files: Files): Origin {
  const session = sessionOf(tab)
  const address = tab.querySelector<HTMLElement>('[data-textpreview-url]')?.dataset.textpreviewUrl
  const origin = file !== undefined && session !== undefined ? fileOf(session, file, files) : address === undefined ? undefined : fileAt(address, files)
  return origin ?? { kind: 'other', title: titleOf(tab) }
}
