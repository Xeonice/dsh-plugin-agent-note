/** What dsh knows of files: what each is called in a tab, and where it is on the disk. */
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import { selectSessionDirectory } from '@deepseek-ai/dsh-api-session-controller/client/directories'
import type { Resources } from '@deepseek-ai/dsh-client-resources/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { fileAddressFor, isAbsoluteWorkspacePath, parseFileAddress, resolveWorkspacePath } from '@deepseek-ai/dsh-util-workspace-path'
import type { Origin } from './piece.ts'

/** The parts of dsh that know it. */
export interface Files {
  readonly resources: Pick<Resources, 'source'>
  readonly sessions: Pick<ISessions, 'list'>
}

const directoryOf = (session: string, { sessions }: Pick<Files, 'sessions'>): string | undefined => selectSessionDirectory(sessions.list.getSnapshot(), session as SessionId)

/**
 * The file with this address. A link may name it from where a session works, or by way of another link. dsh says where that
 * leads while the file is open, so that one file always has one path.
 * @returns undefined for what is no file, and as long as nobody knows where it is.
 */
export function fileAt(address: string, files: Files): Extract<Origin, { kind: 'file' }> | undefined {
  const named = parseFileAddress(address)
  if (named === undefined) return undefined
  const { absolutePath } = (files.resources.source(address).getSnapshot().value ?? {}) as { readonly absolutePath?: unknown }
  if (typeof absolutePath === 'string') return { kind: 'file', path: absolutePath, address }
  const path = named.scope === 'absolute' ? named.path : resolveWorkspacePath(directoryOf(named.sessionId, files), named.path)
  return isAbsoluteWorkspacePath(path) ? { kind: 'file', path, address } : undefined
}

/** The file that a session has this path for, which may begin where the session works. */
export function fileOf(session: string, path: string, files: Files): Extract<Origin, { kind: 'file' }> | undefined {
  return fileAt(fileAddressFor(session, directoryOf(session, files), path), files)
}
