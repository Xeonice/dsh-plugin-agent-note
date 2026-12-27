/**
 * Takes a message about a note apart again, as `client/note-to-agent/message.ts` has written it: the page to show it, and dsh
 * to know which comments an agent works on. What the plugin itself says in one is here, as that is how it is found again.
 */
import { closingLine, readCommented, readMention, written, type Told } from '../../../md-comments/src/shared-with-plugins/both/message.ts'

/** What the note is called. */
export const TITLE_LINE = {
  zh: '（这篇笔记的标题是《{title}》。回答里提到它时请写标题，链接的文字也一样，不要写文件名。）',
  en: '(This note is titled "{title}". Call it by its title in your answer, in the text of links too, and not by the name of its file.)',
}

/** What the agent is to do with the comments. */
export const CLOSING_LINE = {
  zh: '（共 {count} 条批注。请逐条处理，每条都用 note_comment 按编号答复：改好了用 changed，不改用 declined 并说明理由，需要我来定用 question。）',
  en: '(Comments: {count}. Work through them one by one, and answer each by its id with note_comment: changed once you have made the change, declined with your reason if you do not make it, question if I have to decide.)',
}

export interface MessageParts {
  /** Of the note. */
  readonly path: string
  readonly comments: readonly Told[]
  /** Where the user's own sentence is. Without comments, the name of the note is in front of it. */
  readonly from: number
  readonly to: number
}

/** Says how many comments there are, which is the only number in it. */
const CLOSING = closingLine(Object.values(CLOSING_LINE))
/** Says what the note is called. */
const TITLE = `\\n\\n${written(Object.values(TITLE_LINE), '.*?')}`
/** Before the closing line, or as the last line itself. */
const TITLE_AT_END = new RegExp(`${TITLE}$`)

/**
 * What says the title in any text, from a place in it on. It is not only at the end when the user has got a message back
 * into the field, where they see all of it, and has written on behind it.
 */
export function findTitle(text: string, from: number): { readonly start: number; readonly end: number } | undefined {
  const title = new RegExp(TITLE, 'g')
  title.lastIndex = from
  const found = title.exec(text)
  return found === null ? undefined : { start: found.index, end: title.lastIndex }
}

/** Take a message of the page apart. Undefined for any other text, also when only a sign is different. */
export function readMessage(message: string): MessageParts | undefined {
  const mention = readMention(message)
  const end = TITLE_AT_END.exec(message)?.index
  if (mention !== undefined && end !== undefined) return { path: mention.path, comments: [], from: 0, to: end }
  const parts = readCommented(message, CLOSING)
  return parts === undefined ? undefined : { ...parts, to: Math.max(parts.from, TITLE_AT_END.exec(message.slice(0, parts.to))?.index ?? parts.to) }
}
