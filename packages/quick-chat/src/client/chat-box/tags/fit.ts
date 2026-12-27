/** Works out how all that goes with a message is said in one line, however much it is and however narrow the box. */

/** How wide each tag would be, in px. */
export interface Widths {
  /** Those with a name of their own, in their order. */
  readonly named: readonly number[]
  /** What says how many more of them there are, */
  readonly more: number
  /** and what stands for all of them. */
  readonly all: number
  /** The others. They give way to nothing. */
  readonly rest: readonly number[]
}

export interface Fit {
  /** How many are named, before one tag that stands for the others. */
  readonly shown: number
  /** There is not even room for the icons. */
  readonly isPlain: boolean
}

/** Between two tags. */
export const GAP = 6

export function fitIn(room: number, { named, more, all, rest }: Widths): Fit {
  const fits = (tags: readonly number[]): boolean => tags.reduce((sum, width) => sum + width, 0) + GAP * (tags.length - 1) <= room
  for (let shown = named.length; shown > 0; shown -= 1) {
    if (fits([...named.slice(0, shown), ...shown < named.length ? [more] : [], ...rest])) return { shown, isPlain: false }
  }
  return { shown: 0, isPlain: !fits([...named.length > 0 ? [all] : [], ...rest]) }
}
