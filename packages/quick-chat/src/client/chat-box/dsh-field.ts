/**
 * dsh's own message field, which comes with every conversation it draws. A conversation has only one editor on the page: the
 * field that is drawn last takes it from the others, and leaves them with none when it goes. Then what is left is drawn anew,
 * in the frame dsh lets plugins put around both.
 */
import { cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { Store } from '../../../../md-comments/src/shared-with-plugins/client/store.ts'

type Drawn = ReactElement<{ readonly children?: ReactNode }>
const has = (node: ReactNode, mark: string): node is Drawn => isValidElement<object>(node) && mark in node.props

/**
 * Put something else where dsh's field is in what it draws of a conversation.
 * @returns undefined when it is not where this dsh has it.
 */
export function withField(node: ReactNode, change: (field: Drawn) => ReactNode): ReactNode | undefined {
  if (!isValidElement<{ readonly children?: ReactNode }>(node)) return undefined
  const { children } = node.props
  if (!has(node, 'data-conversation-scroll')) {
    // Whatever else is around it has nothing but that in it.
    const inner = withField(children, change)
    return inner === undefined ? undefined : cloneElement(node, undefined, inner)
  }
  const parts = (Array.isArray(children) ? children : [children]) as readonly ReactNode[]
  // Each stays where it is among the others, so what the conversation shows is not drawn anew.
  return parts.some(part => has(part, 'data-composer-seat')) ? cloneElement(node, undefined, ...parts.map(part => has(part, 'data-composer-seat') ? change(part) : part)) : undefined
}

class Count extends Store<number> {
  readonly add = (): void => { this.set(this.getSnapshot() + 1) }
}
/** How often the box has had the editor of a conversation that something else on the page shows too. That is drawn anew then, and takes it back. */
export const taken = new Count(0)
