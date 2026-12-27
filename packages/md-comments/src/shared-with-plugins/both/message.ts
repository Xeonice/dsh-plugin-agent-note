/**
 * Takes the comments out of a message to an agent again, as `client/message.ts` has written them: the page to show them, and
 * dsh to know what the agent works on.
 */

/** What a comment starts with, in any language a message was written in. That need not be the one the page has now. */
export const COMMENT_WORD = { zh: '批注', en: 'Comment' }

/** A comment as a message says it. */
export interface Told {
  readonly id: string
  /** What the comment is on: a heading, or that it is all of the file. */
  readonly place: string
  readonly passage?: string
  readonly text: string
}

const MENTION = /^(?:@"([^"\n]+)"|@(\S+)|`([^\n]+)`)(?=\s)/

/** The file a message starts with, and where the name of it ends. */
export function readMention(message: string): { readonly path: string; readonly end: number } | undefined {
  const [mention, quotedPath, plainPath, codePath] = MENTION.exec(message) ?? []
  return mention === undefined ? undefined : { path: (quotedPath ?? plainPath ?? codePath)!, end: mention.length }
}

/**
 * How a line for the agent is written, in any language and word for word: the user may write on behind it, and that is not
 * to be taken for a part of it. When the words are other ones some day, these are still in old messages.
 * @param copies - the line in each language.
 * @param value - what may stand where these have a value.
 */
export const written = (copies: readonly string[], value: string): string =>
  `(?:${copies.map(copy => copy.split(/\{\w+\}/).map(words => words.replace(/[().]/g, '\\$&')).join(value)).join('|')})`

/** The last line of a message with comments, which says how many there are. That is the only number in it. */
export const closingLine = (copies: readonly string[]): RegExp => new RegExp(`^${written(copies, '\\d+')}$`)

export interface Commented {
  readonly path: string
  readonly comments: readonly Told[]
  /** What stands between the comments and the last line. */
  readonly from: number
  readonly to: number
}

/**
 * The comments in a message. Undefined for any other text, also when only a sign is different.
 * @param closing - the last line, as `closingLine` has it.
 */
export function readCommented(message: string, closing: RegExp): Commented | undefined {
  const mention = readMention(message)
  if (mention === undefined) return undefined
  const last = message.lastIndexOf('\n') + 1
  const count = closing.test(message.slice(last)) ? Number(/\d+/.exec(message.slice(last))![0]) : 0
  if (count === 0 || !message.startsWith('\n\n', mention.end) || message.slice(last - 2, last) !== '\n\n') return undefined
  const comments: Told[] = []
  let from = mention.end + 2
  while (comments.length < count) {
    // An empty line ends a comment, as those in it have their sign. The user's own quote behind the last one stays theirs.
    const end = message.indexOf('\n\n', from)
    const comment = end === -1 ? undefined : readComment(message.slice(from, end).split('\n'))
    if (comment === undefined) return undefined
    comments.push(comment)
    from = end + 2
  }
  return { path: mention.path, comments, from, to: Math.max(from, last - 2) }
}

const HEAD = new RegExp(`^> ${written(Object.values(COMMENT_WORD), '')} ([\\w-]+) · (.+)$`)

function readComment([head = '', ...lines]: readonly string[]): Told | undefined {
  const [, id, place] = HEAD.exec(head) ?? []
  const gap = lines.indexOf('>')
  if (id === undefined || place === undefined || gap === -1 || gap === lines.length - 1 || lines.some(line => !line.startsWith('>'))) return undefined
  const bare = (line: string): string => line.replace(/^> ?/, '')
  const passage = lines.slice(0, gap).map(bare).filter(line => line.startsWith('>')).map(bare).join('\n')
  return { id, place, ...passage === '' ? {} : { passage }, text: lines.slice(gap + 1).map(bare).join('\n') }
}
