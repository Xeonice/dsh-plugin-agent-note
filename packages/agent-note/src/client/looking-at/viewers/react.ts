/**
 * What React keeps of an element of dsh's, for what the page does not say. dsh promises none of it: whatever is taken from
 * here is to be checked, and done without when it is not there.
 */

interface Fiber {
  readonly memoizedProps: unknown
  readonly return: Fiber | null
}

/** What the components around an element were given, the nearest first. */
export function* givenAround(element: Element): Iterable<unknown> {
  const key = Object.keys(element).find(key => key.startsWith('__reactFiber$'))
  let fiber = key === undefined ? null : (element as unknown as Record<string, Fiber | null>)[key]
  for (; fiber; fiber = fiber.return) yield fiber.memoizedProps
}

export const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
