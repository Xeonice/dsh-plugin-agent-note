/** Tells what is drawn in a conversation that it is drawn in the box, and what that is over. */
import { createContext } from 'react'

/** Id of the subject. Undefined where dsh shows the conversation itself. */
export const Over = createContext<string | undefined>(undefined)
