/** Files as the library reads and writes them, next to those of `ctx.fs`. */
import { isUtf8 } from 'node:buffer'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/** Write a file in one step, so nobody ever reads half of it. */
export async function replaceFile(path: string, data: string | Buffer): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  // Without the name of the file, which may be as long as names can be.
  const draft = join(dirname(path), `.${randomUUID()}`)
  try {
    await writeFile(draft, data)
    await rename(draft, path)
  } catch (error: unknown) {
    await rm(draft, { force: true })
    throw error
  }
}

/** Text as `ctx.fs` reports it for its own changes, or undefined without any. */
export async function textIn(path: string): Promise<string | undefined> {
  const data = await readFile(path).catch(ignoreMissing)
  return data === undefined || !isUtf8(data) ? undefined : normalized(data.toString('utf8'))
}

/** A text without what only its file needs. */
export const normalized = (text: string): string => text.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n')

export function ignoreMissing(error: NodeJS.ErrnoException): undefined {
  if (error.code !== 'ENOENT') throw error
}
