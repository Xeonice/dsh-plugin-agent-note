/** What dsh keeps in the browser of the messages the user has begun on its pages of conversations. It tells of the one on the page only. */
import { isText, partsOf } from '../../../../md-comments/src/shared-with-plugins/client/stored.ts'

/** Whether the user has begun to write in a conversation. Not known of a dsh that has it elsewhere. */
export function hasBegunIn(session: string): boolean {
  try {
    const { draft } = partsOf(JSON.parse(localStorage.getItem(`dsh.conversation.${session}`) ?? 'null'))
    const text = isText(draft) ? draft : partsOf(draft).text
    return isText(text) && text.trim() !== ''
  } catch {
    return false
  }
}
