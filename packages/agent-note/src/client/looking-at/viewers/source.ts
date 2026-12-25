/** dsh's new viewer for code, which the user can switch on. Only the lines in sight are on the page, so the editor in it is asked. */
import { linesOf } from './lines.ts'
import { inSight, isDrawn, type Viewer } from './viewer.ts'

/** What is used of CodeMirror's view. */
interface View {
  readonly state: {
    readonly selection: { readonly main: { readonly from: number; readonly to: number } }
    readonly doc: { sliceString(from: number, to?: number): string }
  }
  readonly viewport: { readonly from: number; readonly to: number }
  readonly contentDOM: HTMLElement
  readonly scrollDOM: HTMLElement
  coordsAtPos(at: number): { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number } | null
}

/** `EditorView.findFromDOM` goes by this as well. dsh does not share the CodeMirror it has, so that cannot be called. */
function viewIn(content: Element | null): View | undefined {
  const { cmTile } = (content ?? {}) as { readonly cmTile?: { readonly view?: View; readonly root?: { readonly view?: View } } }
  return cmTile?.view ?? cmTile?.root?.view
}

export const source: Viewer = {
  root: '[data-code-preview] .cm-editor',
  read: (root, { range }) => {
    const view = viewIn(root.querySelector('.cm-content'))
    if (view === undefined) return undefined
    const { doc, selection: { main: { from, to } } } = view.state
    const lines = linesOf(doc.sliceString(0, from), doc.sliceString(from, to))
    return lines && { ...lines, ranges: [range], scroller: view.scrollDOM, rect: () => isDrawn(root) ? placeOf(view, from, to) : undefined }
  },
}

/** From the first line of it to the last. Those that are not drawn are above or below what is. */
function placeOf(view: View, from: number, to: number): DOMRect | undefined {
  const { viewport, scrollDOM } = view
  if (to < viewport.from || from > viewport.to) return undefined
  const [all, first, last] = [view.contentDOM.getBoundingClientRect(), view.coordsAtPos(from), view.coordsAtPos(to)]
  const isOneLine = first !== null && first.top === last?.top
  const [left, right] = isOneLine ? [first.left, last!.right] : [all.left, all.right]
  const [top, bottom] = [first?.top ?? all.top, last?.bottom ?? all.bottom]
  return inSight(new DOMRect(left, top, Math.max(1, right - left), bottom - top), scrollDOM)
}
