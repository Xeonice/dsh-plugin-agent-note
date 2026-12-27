/** What the user can have in front of them in dsh, and a piece of it that they have selected. */

/** Where in something a piece is, as far as what shows it lets on. The first is 1, and both ends are in it. */
export type Where =
  /** Without `isAbout`, these are exactly the lines. */
  | { readonly kind: 'lines'; readonly from: number; readonly to: number; readonly isAbout?: true }
  | { readonly kind: 'pages'; readonly from: number; readonly to: number }
  | { readonly kind: 'cells'; readonly sheet: string; readonly range: string }
  | { readonly kind: 'heading'; readonly heading: string }

export type Origin =
  /** `address` is what dsh calls the file in a tab, and opens it by. */
  | { readonly kind: 'file'; readonly path: string; readonly address: string }
  | { readonly kind: 'conversation'; readonly session: string; readonly title: string }
  /** Something without a path of its own, as a terminal, by what its tab says. */
  | { readonly kind: 'other'; readonly title: string }

export interface Piece {
  readonly origin: Origin
  /** As it is to be read: no line numbers, cells with tabs between them. */
  readonly text: string
  readonly where?: Where
}

/** A piece while it is selected on the screen. */
export interface Selected {
  readonly piece: Piece
  /** Where it is by now. Undefined when it is out of sight. */
  readonly rect: () => DOMRect | undefined
  /** To mark it with, once the user writes elsewhere. None when it is painted on a canvas. */
  readonly ranges: readonly Range[]
  /** What it scrolls in. */
  readonly scroller: HTMLElement | undefined
  /** What it shows in, where that scrolls by itself. */
  readonly room?: HTMLElement | undefined
}

/** What a tab in the right sidebar shows, when that can go with a message as a whole. */
export type InFront =
  | { readonly kind: 'file'; readonly path: string; readonly address: string }
  | { readonly kind: 'site'; readonly url: string }
