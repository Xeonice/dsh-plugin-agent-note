/** Pictures that are files of the user's, read for a message: an agent that can see them does then, and has not only their paths. */
import { classifyFileType } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { fileMediaUrl, pathPartsOf } from '@deepseek-ai/dsh-util-workspace-path'
import { pictureOf } from '../chat-box/picture.ts'
import type { Picture } from '../../shared-with-plugins/client/outgoing.ts'

export const isPicture = (path: string): boolean => classifyFileType(path) === 'image'

/** Where the browser loads a file from. */
export const fileUrl = (path: string): string | undefined => fileMediaUrl(document.baseURI, path)

/** @returns undefined for what is no picture that dsh takes, or cannot be read. The message has the path of it all the same. */
export async function pictureAt(path: string): Promise<Picture | undefined> {
  const url = isPicture(path) ? fileUrl(path) : undefined
  if (url === undefined) return undefined
  try {
    const answer = await fetch(url)
    const content = answer.ok ? await answer.blob() : undefined
    const picture = content && await pictureOf(new File([content], pathPartsOf(path).name, { type: content.type }))
    // dsh leads to an address that has the version of the file in it.
    return picture && { ...picture, id: answer.url, isNamed: true }
  } catch {
    return undefined
  }
}
