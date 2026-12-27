/** What other plugins can do with the comments on a file, by the address that dsh has for it in a tab. This is `ctx.mdComments`. */
import type { Store } from './store.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Only there while the plugin for comments is. `ctx.inject(['mdComments'], …)` waits for it. */
    mdComments: CommentsFace
  }
}

export interface UnsentComment {
  readonly id: string
  /** What the user has said there last. */
  readonly text: string
  /** The words of the file it is on. Undefined for one on the whole file. */
  readonly passage: string | undefined
}

export interface UnsentComments {
  /** Those that no conversation has got. */
  readonly items: readonly UnsentComment[]
  /** Whether the column with them is open beside the text. It still is when another tab is in front of that. */
  readonly isShown: boolean
}

export interface CommentsFace {
  /** The same source each time for the same file. Undefined in it while the file has no comments, or cannot have any. */
  readonly of: (address: string) => Pick<Store<UnsentComments | undefined>, 'getSnapshot' | 'subscribe'>
  /**
   * Whoever calls this sends them. The column does not offer that meanwhile, until the returned function is called. While a
   * message is on its way, keep it until that got there or has failed: nothing else keeps the user from sending the same.
   */
  readonly takeOver: (address: string) => () => void
  /**
   * A message with what is to be sent, after the text of the file is saved. When that fails, the error has a message for
   * the user, in their language. So it has when there is nothing left to send and no `rest`.
   * @param rest - what else is to be said, in Markdown. It stands behind the comments, and is shown as the user's own words.
   * @param without - the ids of those that are not to go along this time.
   */
  readonly pack: (address: string, rest: string, without?: readonly string[]) => Promise<{
    readonly text: string
    /** Put down that a conversation has got them. When that fails, the error says so to the user, and it is done before the next message. */
    readonly onSent: (session: string) => Promise<void>
  }>
  /** Show a comment where it is in the text, as soon as that is on the page. */
  readonly point: (address: string, id: string) => void
  /** What to tell the user, in their language, when the agent of a conversation gets no tools of plugins: it cannot answer comments then. */
  readonly withoutTools: () => string
}
