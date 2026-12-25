/** Reads what waits in a conversation until its agent gets to it. */

/** Whether the user has added it while the agent was at work. It goes along with their next message. */
export const isFromUser = (message: unknown): boolean => (message as { readonly source?: { readonly kind?: unknown } } | null)?.source?.kind === 'user'
