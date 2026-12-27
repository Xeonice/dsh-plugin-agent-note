/** What is used of it. The page has one copy for all plugins. */
declare module 'react-dom' {
  import type { Key, ReactNode, ReactPortal } from 'react'
  export function createPortal(children: ReactNode, container: Element | DocumentFragment, key?: Key | null): ReactPortal
  export function flushSync<R>(change: () => R): R
}
