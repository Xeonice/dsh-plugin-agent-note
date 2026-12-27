/** Puts into words what an agent says of notes, and does with them, where there is one line for it. */
import type { NoteList } from '../../both/contract.ts'
import { titleIn } from '../begun.ts'
import type { Library } from '../library.ts'
import type { Reading } from '../../../../quick-chat/src/client/chat-box/last-words.ts'
import type { Source } from '../../../../quick-chat/src/client/sending/conversations.ts'
import type { TalkTranslate } from '../talk-locales.ts'
import { isNoteTool, nameIn, noteCall } from './note-call.ts'
import { plainWith } from './titles.ts'

/** @param list - undefined until the page knows the notes. */
export function readingOf(list: NoteList | undefined, t: TalkTranslate): Reading {
  return {
    plain: plainWith(list, title => title === '' ? t('chat.untitled') : t('card.note', { title })),
    doing: (call) => {
      if (!isNoteTool(call.name)) return undefined
      const { doing, title } = noteCall(call.name, call.args, {}, undefined, path => list && titleIn(path)({ list }))
      return t(`card.${doing}.running`, { note: nameIn(doing, title, t) })
    },
  }
}

/**
 * The same for as long as the list is, as an answer comes in many small steps.
 * @param t - says it in the language of the moment.
 */
export function readingFrom(library: Pick<Library, 'getSnapshot' | 'subscribe'>, t: TalkTranslate): Source<Reading> {
  let last: { readonly list: NoteList | undefined; readonly reading: Reading } | undefined
  return {
    subscribe: library.subscribe,
    getSnapshot: () => {
      const { list } = library.getSnapshot()
      if (last === undefined || last.list !== list) last = { list, reading: readingOf(list, t) }
      return last.reading
    },
  }
}
