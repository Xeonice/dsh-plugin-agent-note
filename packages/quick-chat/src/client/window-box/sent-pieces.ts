/** Pieces in a message the user has sent. dsh shows the beginning of a quote, which for these says less than where they are from. */
import type { UserTextRule } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { oneLine, written } from '../../../../md-comments/src/shared-with-plugins/client/message.ts'
import { enWindow, zhWindow, type WindowKey } from './words.ts'

declare module '@deepseek-ai/dsh-client-ui-conversation/client' {
  interface UserTextDataMap {
    /** `gap`: what is there before the rest. */
    quickChatPiece: { readonly label: string; readonly place: string; readonly text: string; readonly gap: string }
  }
}

const said = (keys: readonly WindowKey[], value: string): string => keys.map(key => written([zhWindow[key], enWindow[key]], value)).join('|')
/** Where something is in the file that is named in front of it. */
const IN_FILE = new RegExp(`^(?:${said(['window.line', 'window.lines', 'window.aboutLine', 'window.aboutLines', 'window.page', 'window.pages'], '\\d+')}|.+![A-Z\\d]+(?::[A-Z\\d]+)?)$`)
/** The name of that file, with nothing but other quotes behind it. */
const NAMED = /(?:^|\n\n)@(?:"([^"\n]+)"|(\S+))\n\n(?:>.*\n+)*$/
/** Or what it is from, when nothing names that. */
const FROM = new RegExp(`^(?:${said(['window.ofConversation', 'window.ofTerminal'], '.*')})$`)

/**
 * Quotes as `messageFor` writes them. Those that end otherwise are left to dsh, as all that others have written.
 * @param saysHeadings - whether what is quoted from a file ends with the heading it is under, which can be called just like a place in it.
 */
export const sentPieces = (saysHeadings: (path: string) => boolean): UserTextRule<'quickChatPiece'> => ({
  id: 'quickChatPiece',
  // Before dsh's own rule for quotes.
  order: -15,
  match(text, from) {
    const quotes = /^>.*(?:\n>.*)*/gm
    quotes.lastIndex = from
    for (const { 0: quote, index } of text.matchAll(quotes)) {
      const [, words, place] = /^([^]+)\n\n— (.+)$/.exec(quote.replace(/^> ?/gm, '')) ?? []
      if (words === undefined || place === undefined) continue
      const [, spaced, plain] = IN_FILE.test(place) ? NAMED.exec(text.slice(0, index)) ?? [] : []
      const path = spaced ?? plain
      const isPlaced = path !== undefined && !saysHeadings(path)
      if (!isPlaced && !FROM.test(place)) continue
      const end = index + quote.length
      const [gap] = /^\n*/.exec(text.slice(end))!
      return { id: 'quickChatPiece', start: index, end: end + gap.length, data: { label: isPlaced ? place : oneLine(words), place, text: words, gap: gap.slice(1) } }
    }
    return undefined
  },
})
