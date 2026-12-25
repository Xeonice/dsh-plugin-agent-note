/** Comments, and the text of a record that has them, for tests. */
import type { Message, Thread } from '../src/shared-with-plugins/both/threads.ts'

export const user = (at: number, text: string): Message => ({ by: 'user', at, text })

export const thread = (id: string, ...messages: readonly Message[]): Thread => ({ id, messages })

export const form = (...threads: readonly object[]): string => `{"form":1,"threads":[\n${threads.map(thread => JSON.stringify(thread)).join(',\n')}\n]}\n`
