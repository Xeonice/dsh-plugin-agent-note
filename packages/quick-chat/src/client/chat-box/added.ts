/** Files the user adds to a message: from a list, from the clipboard, or dropped on the box. */
import type { AddedFile, Picture } from '../../shared-with-plugins/client/outgoing.ts'
import { mediaTypeOf, pictureOf } from './picture.ts'

let count = 0
/** One can still be there from before a reload, when this counted from the beginning too. */
const nextId = (): string => `file-${performance.timeOrigin}-${count += 1}`

/** Pictures dsh takes go to the agent as pictures, and all else as a file it can open. */
export async function added(files: readonly File[]): Promise<{ readonly pictures: readonly Picture[]; readonly files: readonly AddedFile[] }> {
  const pictures = await Promise.all(files.map(pictureOf))
  return {
    pictures: pictures.filter(picture => picture !== undefined),
    files: files.filter(({ type }) => mediaTypeOf(type) === undefined).map(file => ({ id: nextId(), name: file.name, file })),
  }
}

/** The way back, for a field of dsh's. */
export function fileOf(one: Picture | AddedFile): File {
  if ('file' in one) return new File([one.file], one.name, { type: one.file.type })
  return new File([Uint8Array.from(atob(one.data), letter => letter.charCodeAt(0))], one.name, { type: one.mediaType })
}

/** Where a file is on the disk, which only the desktop app tells. Undefined for one that only the clipboard has. */
export function pathOf(file: File): string | undefined {
  const { __DSH_HOST_PATHS__: host } = globalThis as { readonly __DSH_HOST_PATHS__?: { pathFor(file: File): string | null | undefined } }
  return host?.pathFor(file) || undefined
}
