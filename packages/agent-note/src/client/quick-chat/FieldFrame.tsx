/** Around every conversation on the page, for the box to be without dsh's own message field where it has to. */
import { cloneElement, useContext, useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { Without, canBeWithout, taken, withField } from './dsh-field.ts'

export function FieldFrame({ children }: { readonly children?: ReactNode }) {
  return useContext(Without) === undefined ? <Outside>{children}</Outside> : <Inside>{children}</Inside>
}

function Outside({ children }: { readonly children?: ReactNode }) {
  const count = useSyncExternalStore(taken.subscribe, taken.getSnapshot)
  return count === 0 ? children : withField(children, field => cloneElement(field, { key: `agent-note-${count}` })) ?? children
}

function Inside({ children }: { readonly children?: ReactNode }) {
  const without = useContext(Without)
  const rest = without === 'keeps' ? undefined : withField(children, () => null)
  const isUnknown = without === 'must' && rest === undefined
  const hasField = rest === undefined && !isUnknown
  const hadField = useRef(hasField)
  useEffect(() => {
    // It had been there first, before dsh showed the conversation as well.
    if (hadField.current && !hasField && without === 'must') taken.add()
    hadField.current = hasField
    if (isUnknown) canBeWithout.end()
  }, [hasField, isUnknown, without])
  return isUnknown ? null : rest ?? children
}
