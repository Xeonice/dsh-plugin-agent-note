/**
 * Notes up to 0.4.0 have a box of their own built in: 0.4.0 over the whole window as well, and 0.3 only over a note. Both
 * would write down which conversation the user is in, and in 0.4.0 what they have begun, under the same names as this one.
 * So this one stays away for as long as they are there.
 */
import type { Context, Fiber } from '@deepseek-ai/cordis'
import type { SlotMap } from '@deepseek-ai/dsh-client-ui-slots/client'

/** What only those have in dsh. */
const THEIRS = 'agent-note.conversation' as keyof SlotMap & string

/** @param start - puts the box into dsh, in a context that goes when it has to. */
export function unlessBuiltIn(ctx: Context, start: (ctx: Context) => void): void {
  let own: Fiber | undefined
  let isBuiltIn = false
  let isDone = false
  const look = (): void => {
    if (isDone) return
    if (isBuiltIn) {
      void own?.dispose()
      own = undefined
    } else own ??= ctx.plugin({ name: 'quick-chat-box', apply: start })
  }
  // They can come later than this, and go before it.
  ctx.slots.inject(THEIRS, () => {
    isBuiltIn = true
    look()
    return () => {
      isBuiltIn = false
      look()
    }
  })
  ctx.effect(() => () => { isDone = true }, 'quick-chat: beside older notes')
  look()
}
