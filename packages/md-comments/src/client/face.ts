/** What this plugin lets others do with the comments on a file, who then need not know how these are kept, sent or put into words. */
import type { CommentsFace, UnsentComment, UnsentComments } from '../shared-with-plugins/client/file-comments.ts'
import type { Thread } from '../shared-with-plugins/both/threads.ts'
import { unsentIn, type CommentedFile, type CommentedFiles } from './beside-file/commented.ts'
import type { Translate } from './locales.ts'

type UnsentSource = ReturnType<CommentsFace['of']>

/** @param failureIn - what the user is told about a failure. */
export function faceOf(files: Pick<CommentedFiles, 'at'>, failureIn: (cause: unknown, t: Translate) => string, t: Translate): CommentsFace {
  const sources = new Map<string, UnsentSource>()
  const inWords = <T>(done: Promise<T>): Promise<T> => done.catch((cause: unknown) => { throw new Error(failureIn(cause, t), { cause }) })
  return {
    of: (address) => {
      const source = sources.get(address) ?? sourceOf(files.at(address))
      sources.set(address, source)
      return source
    },
    takeOver: address => files.at(address).takeOver(),
    pack: async (address, rest, without) => {
      const { text, onSent } = await inWords(files.at(address).pack(rest, t, without))
      return { text, onSent: session => inWords(onSent(session)) }
    },
    point: (address, id) => { files.at(address).want(id) },
    withoutTools: () => t('send.noTool'),
  }
}

function sourceOf({ getSnapshot, subscribe }: Pick<CommentedFile, 'getSnapshot' | 'subscribe'>): UnsentSource {
  // React takes another object for news.
  let last: UnsentComments | undefined
  return {
    subscribe,
    getSnapshot: () => {
      const { now, isOpen } = getSnapshot()
      const next = now === undefined || now.threads.length === 0 ? undefined : { items: unsentIn(now).map(itemOf), isShown: isOpen }
      if (JSON.stringify(next) !== JSON.stringify(last)) last = next
      return last
    },
  }
}

const itemOf = ({ id, messages, passage }: Thread): UnsentComment => ({ id, text: messages.at(-1)!.text, passage: passage?.exact })
