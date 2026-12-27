/**
 * Which conversations work on the comments of which notes right now. What they change meanwhile is what the user can take
 * back, and nothing else is. A round lasts until its conversation has nothing left to do, so none outlives dsh.
 */
import { sep } from 'node:path'

interface Round {
  readonly sessions: Set<string>
  /** What the note said when this plugin looked last. Whatever it says else was written with something that tells nobody. */
  text: string
}

export class Rounds {
  /** By the path of their note. */
  readonly #open = new Map<string, Round>()
  /** Sessions that go on for another one, and the conversation it all started in. */
  readonly #leads = new Map<string, string>()
  /** Subagents, and the conversation the user sees their work in. */
  readonly #seenIn = new Map<string, string>()

  /** A subagent works for the session that has started it, and one that takes the place of another goes on with what that had. */
  follow(session: string, other: string, origin: 'subagent' | 'rewind'): void {
    this.#leads.set(session, this.leadOf(other))
    if (origin === 'subagent') this.#seenIn.set(session, this.seenIn(other))
  }

  /** The conversation a session belongs to. */
  leadOf(session: string): string {
    return this.#leads.get(session) ?? session
  }

  /** The conversation to name for what a session does. A subagent does not come back once dsh was closed, so nobody could tell whose it was. */
  seenIn(session: string): string {
    return this.#seenIn.get(session) ?? session
  }

  /** All that are at work now. */
  conversations(): string[] {
    return [...new Set([...this.#open.values()].flatMap(({ sessions }) => [...sessions]))]
  }

  /** What a note said last, while somebody works on its comments. */
  textOf(path: string): string | undefined {
    return this.#open.get(path)?.text
  }

  isIn(path: string, session: string | undefined): boolean {
    return session !== undefined && this.#open.get(path)?.sessions.has(this.leadOf(session)) === true
  }

  /** The notes a conversation works on. */
  notesOf(session: string): string[] {
    return [...this.#open].flatMap(([path, { sessions }]) => sessions.has(session) ? [path] : [])
  }

  join(path: string, session: string, text: string): void {
    const sessions = this.#open.get(path)?.sessions ?? new Set<string>()
    this.#open.set(path, { sessions: sessions.add(this.leadOf(session)), text })
  }

  leave(path: string, session: string): void {
    const round = this.#open.get(path)
    round?.sessions.delete(session)
    if (round?.sessions.size === 0) this.#open.delete(path)
  }

  /** The note says this now, and it is known who has written it. */
  saw(path: string, text: string): void {
    const round = this.#open.get(path)
    if (round !== undefined) round.text = text
  }

  /** A note has gone from one place to another, or a folder with all in it. */
  move(from: string, to: string): void {
    for (const [path, round] of [...this.#open]) if (path === from || path.startsWith(from + sep)) {
      this.#open.delete(path)
      this.#open.set(to + path.slice(from.length), round)
    }
  }

  drop(path: string): void {
    this.#open.delete(path)
  }
}
