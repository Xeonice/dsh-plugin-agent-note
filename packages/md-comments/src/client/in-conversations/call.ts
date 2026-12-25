/** What an agent does with the comments on a file, read from its call. */
import { resolveWorkspacePath } from '@deepseek-ai/dsh-util-workspace-path'
import type { CallRecord } from '../../both/contract.ts'
import { OUTCOMES, type Outcome } from '../../shared-with-plugins/both/threads.ts'

export interface CommentCall {
  readonly doing: 'list' | 'reply'
  /** Of the file, as soon as the agent has written it. */
  readonly path?: string
  readonly outcome?: Outcome
  /** How many comments are left to answer. */
  readonly left?: number
}

/**
 * @param args - what the agent has written of the call so far.
 * @param meta - what the Host has put on record beside the result. Other versions may have put something else there.
 */
export function readCall(args: { text(key: string): string | undefined }, meta: unknown, cwd: string | undefined): CommentCall {
  const { path: found, left } = (typeof meta === 'object' ? meta ?? {} : {}) as { readonly [Key in keyof CallRecord]: unknown }
  const given = args.text('path') ?? ''
  const path = typeof found === 'string' ? found : given === '' ? undefined : resolveWorkspacePath(cwd, given)
  const outcome = OUTCOMES.find(outcome => outcome === args.text('outcome'))
  return {
    doing: args.text('action') === 'reply' ? 'reply' : 'list',
    ...path === undefined ? {} : { path },
    ...outcome === undefined ? {} : { outcome },
    ...typeof left === 'number' ? { left } : {},
  }
}
