/** Pieces in a message the user has sent. dsh shows the beginning of a quote, which for these says less than where they are from. */
import type { UserTextRule } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { oneLine, written } from '../../../../md-comments/src/shared-with-plugins/client/message.ts'
import { findMention } from '../../../../agent-note/src/client/note-to-agent/message.ts'
import { enWindow, zhWindow, type WindowKey } from './words.ts'

declare module '@deepseek-ai/dsh-client-ui-conversation/client' {
  interface UserTextDataMap {
    /** `gap`: what is there before the rest. */
    agentNotePiece: { readonly label: string; readonly place: string; readonly text: string; readonly gap: string }
  }
}

const said = (keys: readonly WindowKey[], value: string): string => keys.map(key => written([zhWindow[key], enWindow[key]], value)).join('|')
/** Where something is in the file that is named in front of it. */
const IN_FILE = new RegExp(`^(?:${said(['window.line', 'window.lines', 'window.aboutLine', 'window.aboutLines', 'window.page', 'window.pages'], '\\d+')}|.+![A-Z\\d]+(?::[A-Z\\d]+)?)$`)
/** The name of that file, with nothing but other quotes behind it. */
const NAMED = /(?:^|\n\n)(@(?:"[^"\n]+"|\S+))\n\n(?:>.*\n+)*$/
/** Or what it is from, when nothing names that. */
const FROM = new RegExp(`^(?:${said(['window.ofConversation', 'window.ofTerminal'], '.*')})$`)

/** Whether a place is one in a file. What is quoted from a note ends with a heading, which can be called just like that. */
function isInFile(place: string, before: string): boolean {
  const [, mention] = IN_FILE.test(place) ? NAMED.exec(before) ?? [] : []
  return mention !== undefined && findMention(mention, 0) === undefined
}

/** Quotes as `messageFor` writes them. Those that end otherwise are left to dsh, as all that others have written. */
export const sentPieces: UserTextRule<'agentNotePiece'> = {
  id: 'agentNotePiece',
  // Before dsh's own rule for quotes.
  order: -15,
  match(text, from) {
    const quotes = /^>.*(?:\n>.*)*/gm
    quotes.lastIndex = from
    for (const { 0: quote, index } of text.matchAll(quotes)) {
      const [, words, place] = /^([^]+)\n\n— (.+)$/.exec(quote.replace(/^> ?/gm, '')) ?? []
      if (words === undefined || place === undefined) continue
      const isPlaced = isInFile(place, text.slice(0, index))
      if (!isPlaced && !FROM.test(place)) continue
      const end = index + quote.length
      const [gap] = /^\n*/.exec(text.slice(end))!
      return { id: 'agentNotePiece', start: index, end: end + gap.length, data: { label: isPlaced ? place : oneLine(words), place, text: words, gap: gap.slice(1) } }
    }
    return undefined
  },
}
