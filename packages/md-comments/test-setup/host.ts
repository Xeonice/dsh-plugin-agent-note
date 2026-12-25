/** A Host for the tests: the real event system, local filesystem and HTTP; only dsh's other services are stand-ins. */
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after } from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import type { FsTarget } from '@deepseek-ai/dsh-fs'
import LocalFileSystem from '@deepseek-ai/dsh-fs-local'
import type { SandboxExecutionPolicy } from '@deepseek-ai/dsh-sandbox'
import { validateJsonSchemaValue, type ToolOutputDefinition } from '@deepseek-ai/dsh-tools'
import { apply } from '../src/host.ts'
import type { FileComments } from '../src/both/contract.ts'
import { passageIn } from '../src/shared-with-plugins/host/thread-changes.ts'
import { OTHER, PLAN } from './world.ts'

export interface Listed {
  readonly path: string
  readonly left: number
  readonly elsewhere?: string
  readonly comments?: readonly { readonly id: string; readonly passage?: string; readonly heading?: string; readonly turn: string; readonly messages: readonly { readonly by: string; readonly text: string; readonly outcome?: string; readonly options?: string[] }[] }[]
}
/** What a call of a tool carries. Every call has one of its own. */
interface Execution { readonly agent?: { readonly session: { readonly id: string } }; readonly signal: AbortSignal; readonly host?: object }
type Tool = { name: string; host: string; description: string; execute(args: object, exec: Execution): Promise<unknown>; output: Pick<ToolOutputDefinition, 'schema' | 'presentationMeta'> & { render(args: object, value: unknown): { text: string }[] } }
type Handler = (request: IncomingMessage, response: ServerResponse, peer: object) => Promise<void>

const cleanups: (() => Promise<void>)[] = []
after(async () => { for (const cleanup of cleanups) await cleanup() })

async function setup() {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'md-comments-')))
  /** The workspace of every Session, except the one called `elsewhere`. */
  const [root, elsewhere] = [join(base, 'workspace'), join(base, 'elsewhere')]
  await Promise.all([root, elsewhere].map(directory => mkdir(directory)))
  process.env.DSH_HOME = join(base, 'home')
  const ctx = new Context()
  const tools = new Map<string, Tool>()
  const policy: SandboxExecutionPolicy = { mode: 'workspace-write', workspaceRoot: root }
  const peer = { principal: { kind: 'owner' } }
  let handler: Handler | undefined
  const provide = (name: string, value: object): void => { ctx.provide(name as never, value as never) }
  provide('tools', { register: (tool: Tool) => { tools.set(tool.name, tool) }, get: (name: string) => tools.get(name) })
  provide('workspaceFiles', { scopeOf: async (id: string) => id === 'unknown' ? undefined : { workspaceRoot: id === 'elsewhere' ? elsewhere : root } })
  provide('sandboxPolicy', { resolve: () => ({ ...policy }) })
  provide('webServer', { register: (route: { handler: Handler }) => { handler = route.handler; return () => {} } })
  await ctx.plugin(LocalFileSystem, {})
  apply(ctx)
  const server = createServer((request, response) => { void handler?.(request, response, peer) })
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
  cleanups.push(async () => {
    await ctx.fiber.dispose()
    server.closeAllConnections()
    server.close()
    await rm(base, { recursive: true, force: true })
  })
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/md-comments/api`
  const at = (path: string): string => join(root, path)
  const target = (path: string): Promise<FsTarget> => ctx.fs.resolve(path, { cwd: root })

  /** A call of the page. */
  const request = async (method: string, path: string, { session = 's1', body, endpoint = 'comments' }: { session?: string; body?: unknown; endpoint?: string } = {}) => {
    const response = await fetch(`${url}/${endpoint}?${new URLSearchParams({ session, path })}`, { method, ...body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) } })
    return { status: response.status, body: await response.json() as FileComments & { id?: string; code?: string; message?: string } }
  }
  const answered = async (...args: Parameters<typeof request>) => {
    const { status, body } = await request(...args)
    assert.equal(status, 200, body.message)
    return body
  }

  const session = (id: string) => {
    const agent = { session: { id } }
    const execution = (more: object = {}): Execution => ({ agent, signal: new AbortController().signal, ...more })
    const call = async (args: object): Promise<Listed> => {
      const { execute, output } = tools.get('md_comment')!
      const value = await execute(args, execution())
      // dsh turns any other result into a failure.
      assert.deepEqual(validateJsonSchemaValue(output.schema, value), [])
      return value as Listed
    }
    const present = async (file: FsTarget, exec: Execution): Promise<void> => {
      const info = await ctx.fs.stat(file)
      ctx.emit('fs/observed', file, info === undefined ? { kind: 'absent' } : { kind: 'present', version: info.version }, exec)
    }
    return {
      call,
      list: (path: string) => call({ action: 'list', path }),
      reply: (path: string, id: string, text = 'Done.', more: object = {}) => call({ action: 'reply', path, id, outcome: 'changed', text, ...more }),
      /** What the built-in `read` tool does. */
      read: async (path: string) => present(await target(path), execution()),
      /** What the built-in `edit` and `write` tools do. */
      builtIn: async (path: string, change: { readonly oldString: string; readonly newString: string } | string, more: object = {}) => {
        const [file, exec] = [await target(path), execution(more)]
        const { version } = typeof change === 'string'
          ? await ctx.fs.writeText(file, change, await ctx.waterfall('fs/write-intent', file, exec, () => undefined))
          : await ctx.fs.editText(file, { ...change, replaceAll: false }, await ctx.waterfall('fs/edit-intent', file, exec, () => undefined))
        ctx.emit('fs/observed', file, { kind: 'present', version }, exec)
      },
      /** What the built-in `apply_patch` does: it asks about all files first, except for what the patch itself makes of them, and then again about each before it changes that. */
      patch: async (steps: readonly { readonly path: string; readonly to?: string; readonly text?: string }[], more: object = {}) => {
        const exec = execution(more)
        const files = await Promise.all(steps.map(async ({ path, to, text }) => ({ file: await target(path), to: to === undefined ? undefined : await target(to), text })))
        const ask = async ({ file, to, text }: typeof files[number], isAsked: (file: FsTarget) => boolean): Promise<void> => {
          const source = to === undefined && text === undefined ? 'fs/delete-intent' : 'fs/edit-intent'
          if (isAsked(file)) await ctx.waterfall(source, file, exec, () => undefined)
          if (to !== undefined && isAsked(to)) await ctx.waterfall('fs/write-intent', to, exec, () => undefined)
        }
        const touched = new Set<string>()
        for (const step of files) {
          await ask(step, ({ targetKey }) => !touched.has(targetKey))
          for (const file of [step.file, step.to]) if (file !== undefined) touched.add(file.targetKey)
        }
        for (const step of files) {
          await ask(step, () => true)
          const { file, to, text } = step
          if (to !== undefined) {
            await ctx.fs.moveFile(file, to, {})
            await present(to, exec)
          } else if (text !== undefined) await ctx.fs.writeText(file, text)
          else await ctx.fs.deleteFile(file)
          await present(file, exec)
        }
      },
      intents: async (path: string, more: object = {}) => {
        const [file, exec] = [await target(path), execution(more)]
        return Object.fromEntries(await Promise.all((['fs/write-intent', 'fs/edit-intent', 'fs/delete-intent'] as const).map(async name =>
          [name, await ctx.waterfall(name, file, exec, () => undefined).then(() => 'allowed', (error: { code?: string }) => error.code)])))
      },
    }
  }
  return {
    base, root, elsewhere, ctx, policy, peer, at, target, session, request,
    tool: () => tools.get('md_comment')!,
    /** Another plugin has a tool of this name. */
    addTool: (name: string): void => { tools.set(name, { ...tools.get('md_comment')!, name }) },
    write: async (path: string, text: string): Promise<void> => {
      await mkdir(dirname(at(path)), { recursive: true })
      await writeFile(at(path), text)
    },
    read: (path: string, options: Parameters<typeof request>[2] = {}) => answered('GET', path, options),
    change: (path: string, body: object, options: Parameters<typeof request>[2] = {}) => answered('POST', path, { ...options, body }),
    /** What a model reads of a result. */
    shown: (args: object, value: unknown): string => tools.get('md_comment')!.output.render(args, value).map(({ text }) => text).join('\n'),
  }
}

export const prepared = async () => {
  const host = await setup()
  await host.write('docs/plan.md', PLAN)
  await host.write('docs/other.md', OTHER)
  const add = async (path: string, text: string, quote?: string): Promise<string> =>
    (await host.change(path, { kind: 'add', text, ...quote === undefined ? {} : { passage: { ...passageIn(PLAN, quote), heading: 'Steps' } } })).id!
  return { ...host, add }
}
