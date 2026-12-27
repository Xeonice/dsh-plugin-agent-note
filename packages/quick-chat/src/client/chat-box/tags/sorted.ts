/** What goes with the message, in the order in which it is shown: what is named by itself first, and then each kind of the rest. */
import type { Enclosure, Kind } from '../../../shared-with-plugins/client/subject.ts'

export interface Group {
  readonly kind: Kind
  readonly items: readonly Enclosure[]
}

export interface Sorted {
  /** Files, and what is like them. */
  readonly named: readonly Enclosure[]
  readonly groups: readonly Group[]
}

export function sorted(enclosures: readonly Enclosure[]): Sorted {
  const kinds = new Map(enclosures.flatMap(({ kind }) => kind === undefined ? [] : [[kind.id, kind] as const]))
  return {
    named: enclosures.filter(({ kind }) => kind === undefined),
    groups: [...kinds.values()].map(kind => ({ kind, items: enclosures.filter(enclosure => enclosure.kind?.id === kind.id) })),
  }
}

/** How many tags there are when each file has one. A single one stands in the line with the text. */
export const tagsIn = ({ named, groups }: Sorted): number => named.length + groups.length

const MOST_SAID = 99
/** How many there are, as it is said where room is little. */
export const countOf = (items: readonly unknown[]): string => items.length > MOST_SAID ? `${MOST_SAID}+` : String(items.length)
