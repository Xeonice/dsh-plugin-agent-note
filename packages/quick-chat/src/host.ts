/** Host half. All that this plugin does is in the page. */
import type { Context } from '@deepseek-ai/cordis'

export const name = 'quick-chat'

export function apply(ctx: Context): void {
  // Plugins built on the box name this in their `inject`, so they run only while it does.
  ctx.provide('quickChat', true)
}
