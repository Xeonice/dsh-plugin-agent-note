/** Recognizes the file addresses this plugin edits. */
import { parseFileAddress } from '@deepseek-ai/dsh-util-workspace-path'
import { noteNameOf } from '../shared.ts'

/** The Session and note a file address names, or undefined when it is not a note of a Session. */
export function parseNoteAddress(address: string): { readonly sessionId: string; readonly path: string; readonly name: string } | undefined {
  const file = parseFileAddress(address)
  if (file?.scope !== 'session') return undefined
  const name = noteNameOf(file.path.replaceAll('\\', '/'))
  return name === undefined ? undefined : { sessionId: file.sessionId, path: file.path, name }
}
