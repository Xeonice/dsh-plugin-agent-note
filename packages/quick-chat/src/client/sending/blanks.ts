/**
 * An empty conversation for each workspace, which the next new one starts in. dsh has a message field only for a
 * conversation, with the model and the permissions that go for it, so there has to be one before anything is said.
 */
import { partsOf, textFrom } from '../../../../md-comments/src/shared-with-plugins/client/stored.ts'
import { BySubject } from '../../shared-with-plugins/client/by-subject.ts'
import { KEYS } from '../browser-keys.ts'
import type { Made, Talk } from './conversations.ts'

function madeFrom(value: unknown): Made | undefined {
  const { session, preset } = partsOf(value)
  return typeof session === 'string' ? { session: session as Made['session'], preset: textFrom(preset) } : undefined
}

export class Blanks extends BySubject<Made> {
  readonly #talk: Pick<Talk, 'isBlank'>
  readonly #make: (workspace: string) => Promise<Made>
  readonly #making = new Set<string>()

  constructor(talk: Pick<Talk, 'isBlank'>, make: (workspace: string) => Promise<Made>) {
    super({ key: KEYS.blanks, read: madeFrom })
    this.#talk = talk
    this.#make = make
  }

  /**
   * The one of a workspace that can be used right now.
   * @param shownByDsh - the conversation on dsh's own page. The user may have been given this one there, and it is theirs then.
   */
  in(workspace: string | undefined, shownByDsh: string | undefined): string | undefined {
    const made = workspace === undefined ? undefined : this.of(workspace)
    return made !== undefined && made.session !== shownByDsh && this.#talk.isBlank(made) ? made.session : undefined
  }

  /** What is known of one of them. Undefined when it is none any more. */
  known(session: string | undefined): Made | undefined {
    const made = [...this.getSnapshot().values()].find(made => made.session === session)
    return made !== undefined && this.#talk.isBlank(made) ? made : undefined
  }

  /**
   * See to it that there is one. One that dsh shows is still there for this, until it is said to be the user's.
   * Does nothing when that does not work: there is one started for the first message then.
   */
  async prepare(workspace: string): Promise<void> {
    const made = this.of(workspace)
    if (this.#making.has(workspace) || made !== undefined && this.#talk.isBlank(made)) return
    this.#making.add(workspace)
    try {
      this.put(workspace, await this.#make(workspace))
    } catch {
      // What is wrong, the user hears when they send something.
    } finally {
      this.#making.delete(workspace)
    }
  }

  /** It has a message now, or was given to the user elsewhere. */
  spend(session: string): void {
    for (const [workspace, made] of this.getSnapshot()) if (made.session === session) this.put(workspace, undefined)
  }
}
