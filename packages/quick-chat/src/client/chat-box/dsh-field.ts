/**
 * dsh's own message field, which comes with every conversation it draws. A conversation has only one editor on the page: the
 * field that is drawn last takes it from the others, and leaves them with none when it goes. So the box has to do without it
 * where dsh shows the same conversation itself. It takes it out of the frame dsh lets plugins put around both.
 */
import { cloneElement, createContext, isValidElement, type ReactElement, type ReactNode } from 'react'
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

/**
 * What a conversation in the box does about the field: it `must` be without, as dsh shows the same one, or is not drawn at all.
 * It is `better` without, as the field takes the files that are dropped elsewhere on the page. Or it `keeps` it, for what dsh
 * asks the user there. Undefined for a conversation outside of the box.
 */
export const Without = createContext<'must' | 'better' | 'keeps' | undefined>(undefined)

class Ability extends Store<boolean> {
  /** This dsh asks for what is around a conversation from here on. */
  readonly begin = (): (() => void) => {
    this.set(true)
    return this.end
  }

  readonly end = (): void => { this.set(false) }
}
/** Whether the box can show a conversation without the field. */
export const canBeWithout = new Ability(false)

class Count extends Store<number> {
  readonly add = (): void => { this.set(this.getSnapshot() + 1) }
}
/** How often the box has taken the editor from a field of dsh's that is still there. That one is drawn anew then, and takes it back. */
export const taken = new Count(0)
