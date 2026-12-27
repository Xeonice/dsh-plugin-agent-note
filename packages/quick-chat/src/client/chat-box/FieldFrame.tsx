/** Around every conversation on the page, to draw dsh's message field anew when the box has left it without an editor. */
import { cloneElement, useSyncExternalStore, type ReactNode } from 'react'
import { taken, withField } from './dsh-field.ts'

export function FieldFrame({ children }: { readonly children?: ReactNode }) {
  const count = useSyncExternalStore(taken.subscribe, taken.getSnapshot)
  return count === 0 ? children : withField(children, field => cloneElement(field, { key: `quick-chat-${count}` })) ?? children
}
