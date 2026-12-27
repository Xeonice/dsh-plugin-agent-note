/** An agent and the notes it can reach, for tests. */
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { setup } from './host.ts'

/** A Host with an agent, and the user's library. */
export async function startAgent(last?: string) {
  const host = await setup(last)
  const agent = host.session('a')
  const library = join(host.base, 'home/data/dsh-plugin-agent-note/notes')
  return {
    ...host, agent, library,
    /** Put a note into the user's library, as another program would. */
    mine: async (path: string, text: string): Promise<string> => {
      await mkdir(dirname(join(library, path)), { recursive: true })
      await writeFile(join(library, path), text)
      return join(library, path)
    },
    text: (path: string) => readFile(path, 'utf8'),
  }
}

/** An error an agent can act on: its code, and what the message has to say. */
export const refused = (expected: string, says: RegExp) => (error: unknown) => {
  assert.equal((error as { code?: string }).code, expected, String(error))
  assert.match((error as Error).message, says)
  return true
}
