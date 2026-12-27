/** Tells the library what agents change in their notes with dsh's own file tools, which do not go through it. */
import { sep } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { FsTarget } from '@deepseek-ai/dsh-fs'
import type { ToolExecution } from '@deepseek-ai/dsh-tools'
import { textIn } from '../disk/files.ts'
import type { NoteLibrary } from '../disk/library.ts'
import { noteNameOf } from '../../both/contract.ts'

export function recordEdits(ctx: Context, library: NoteLibrary, changed: () => void): void {
  /** What notes said when a tool call set out to change them. The call that is allowed to is the one that reports it. */
  const before = new WeakMap<object, Map<string, string | undefined>>()

  const setOut = async (target: FsTarget, actor: object | undefined): Promise<void> => {
    if (actor === undefined || (actor as { host?: unknown }).host !== undefined) return
    const path = ctx.fs.processPath(target)
    if (library.known(path) === undefined && noteNameOf(path.replaceAll(sep, '/')) === undefined) return
    const texts = before.get(actor) ?? new Map<string, string | undefined>()
    before.set(actor, texts.set(path, await textIn(path)))
  }
  // Around all other rules: a change they refuse does not happen.
  ctx.on('fs/write-intent', async (target, actor, next) => { const intent = await next(); await setOut(target, actor); return intent }, { prepend: true })
  ctx.on('fs/edit-intent', async (target, actor, next) => { const intent = await next(); await setOut(target, actor); return intent }, { prepend: true })

  ctx.on('fs/observed', (target, observation, actor) => {
    const path = ctx.fs.processPath(target)
    const texts = actor === undefined ? undefined : before.get(actor)
    if (texts?.has(path) !== true || observation.kind !== 'present') return
    const text = texts.get(path)
    texts.delete(path)
    void library.changedByAgent(path, text, (actor as Partial<ToolExecution>).agent?.session?.id).then((isChanged) => {
      if (isChanged) changed()
    }).catch((error: unknown) => { ctx.logger.warn('agent-note: %s', error) })
  })
}
