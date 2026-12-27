/** What the user has written, with what stands for something else in it: a file they have named with `@`, or another conversation. */
import { isText, listFrom, partsOf } from '../../../../md-comments/src/shared-with-plugins/client/stored.ts'

/** Something of that kind. dsh made it, and knows how to tell an agent of it. */
export interface Reference {
  readonly source: string
  readonly ref: string
  /** Where it is in the text, */
  readonly offset: number
  /** and how much of the text is only there for it. */
  readonly length: number
  readonly label: string
  readonly appearance?: 'session' | 'file' | 'folder' | undefined
  readonly clipboardText: string
}

export interface Written {
  readonly text: string
  readonly references: readonly Reference[]
}

export const NOTHING: Written = { text: '', references: [] }

export const isEmpty = ({ text }: Written): boolean => text.trim() === ''

/** The fields the user writes in, by name. */
interface Fields {
  get(name: string): string | undefined
  keep(name: string, text: string): void
  delete(name: string): boolean
}

/** Goes along with the text wherever that goes, as it starts with the same id. */
const referencesOf = (id: string): string => `${id}\0references`

export function writtenIn(fields: Pick<Fields, 'get'>, id: string): Written {
  const text = fields.get(id) ?? ''
  if (text === '') return NOTHING
  return { text, references: referencesFrom(fields.get(referencesOf(id)), text) }
}

/** What was kept can be from before the text was changed by a version that knows nothing of these. */
function referencesFrom(kept: string | undefined, text: string): readonly Reference[] {
  if (kept === undefined) return []
  try {
    const references = listFrom(JSON.parse(kept)).flatMap((value): Reference[] => {
      const { source, ref, offset, length, label, appearance, clipboardText } = partsOf(value)
      if (!isText(source) || !isText(ref) || !isText(label) || !isText(clipboardText) || typeof offset !== 'number' || typeof length !== 'number') return []
      return [{ source, ref, offset, length, label, clipboardText, ...appearance === 'session' || appearance === 'file' || appearance === 'folder' ? { appearance } : {} }]
    })
    return references.every(({ offset, length, clipboardText }) => text.slice(offset, offset + length) === clipboardText) ? references : []
  } catch {
    return []
  }
}

export function keepWritten(fields: Fields, id: string, { text, references }: Written): void {
  fields.keep(id, text)
  fields.keep(referencesOf(id), text === '' || references.length === 0 ? '' : JSON.stringify(references))
}

export function forgetWritten(fields: Pick<Fields, 'delete'>, id: string): void {
  fields.delete(id)
  fields.delete(referencesOf(id))
}
