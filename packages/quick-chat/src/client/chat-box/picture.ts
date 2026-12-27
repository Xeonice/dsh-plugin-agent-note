/** Reads the pictures the user adds. */
import type { Picture } from '../../shared-with-plugins/client/outgoing.ts'

/** What dsh takes in a message. */
const TYPES: readonly Picture['mediaType'][] = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']

/** For the browser, to offer these only. */
export const PICTURES = TYPES.join(',')

/** @returns undefined for what is no such type. */
export const mediaTypeOf = (type: unknown): Picture['mediaType'] | undefined => TYPES.find(one => one === type)

let count = 0
/** @returns undefined for a file that is no such picture. */
export async function pictureOf(file: File): Promise<Picture | undefined> {
  const { name } = file
  const mediaType = mediaTypeOf(file.type)
  if (mediaType === undefined) return undefined
  const address = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => { resolve(reader.result as string) }
    reader.onerror = () => { reject(reader.error ?? new Error(name)) }
    reader.readAsDataURL(file)
  })
  count += 1
  // One can still be there from before a reload, when this counted from the beginning too.
  return { id: `picture-${performance.timeOrigin}-${count}`, name, mediaType, data: address.slice(address.indexOf(',') + 1) }
}

/** Where the browser loads one from. */
export const addressOf = ({ mediaType, data }: Picture): string => `data:${mediaType};base64,${data}`

/** Pictures on the clipboard, unless they only show what is there as text too, as Word and Excel do it. */
export function pastedPictures(data: Pick<DataTransfer, 'files' | 'getData'>): readonly File[] {
  if (data.getData('text/html') !== '' && data.getData('text/plain').trim() !== '') return []
  return [...data.files].filter(file => file.type.startsWith('image/'))
}
