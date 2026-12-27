/** Tells what is drawn in a conversation that it is drawn in the box, and what that is over. */
import { createContext } from 'react'

/** Id of the subject. Undefined where dsh shows the conversation itself. */
export const Over = createContext<string | undefined>(undefined)

/**
 * On an element around the name of a file in a conversation, when whoever draws that opens the file too. The box has no room
 * for what dsh opens beside its own page of a conversation, and shows that page in place of it. Not so for one of these.
 */
export const OPENS_ITSELF = 'data-agent-note-opens'
