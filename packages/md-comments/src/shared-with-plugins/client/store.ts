/** What the page knows and shows, for components to follow. */

/** A value components can subscribe to. */
export class Store<T> {
  #value: T
  readonly #listeners = new Set<() => void>()

  constructor(value: T) { this.#value = value }

  readonly getSnapshot = (): T => this.#value

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => { this.#listeners.delete(listener) }
  }

  protected set(value: T): void {
    this.#value = value
    for (const listener of [...this.#listeners]) listener()
  }
}
