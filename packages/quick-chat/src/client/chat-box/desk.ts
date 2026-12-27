/**
 * The box puts its own controls into dsh's message field: what goes along, where it goes, and what sends it. dsh lets
 * plugins put something there, and hands down nothing to that. What the box has for it comes this way.
 */
import { createContext, type ReactNode } from 'react'

export interface Desk {
  /** Undefined while the field is not the one the user writes in. */
  readonly controls: ReactNode
  /** The same function each time. @param isThere - whether the field can be written in. */
  readonly onField: (isThere: boolean) => void
}

/** Undefined for a field that is not in the box. */
export const InField = createContext<Desk | undefined>(undefined)

/** Whether all of the conversation shows above the field. */
export const IsWhole = createContext(true)
