/** Pictures that go with a message. */

/** What dsh takes in one. */
const TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const
type PictureType = typeof TYPES[number]

export interface Picture {
  readonly id: string
  readonly name: string
  readonly mediaType: PictureType
  /** Base64. */
  readonly data: string
}

/** For the browser, to offer these only. */
export const PICTURES = TYPES.join(',')

const isType = (type: string): type is PictureType => (TYPES as readonly string[]).includes(type)

let count = 0
/** @returns undefined for a file that is no such picture. */
export async function pictureOf(file: File): Promise<Picture | undefined> {
  const { name, type } = file
  if (!isType(type)) return undefined
  const address = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => { resolve(reader.result as string) }
    reader.onerror = () => { reject(reader.error ?? new Error(name)) }
    reader.readAsDataURL(file)
  })
  count += 1
  return { id: `picture-${count}`, name, mediaType: type, data: address.slice(address.indexOf(',') + 1) }
}

/** Where the browser loads one from. */
export const addressOf = ({ mediaType, data }: Picture): string => `data:${mediaType};base64,${data}`
