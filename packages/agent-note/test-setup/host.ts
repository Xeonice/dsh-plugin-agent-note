/** A Host for the tests: the real event system, local filesystem and HTTP; only dsh's other services are stand-ins. */
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after } from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import type { FsTarget } from '@deepseek-ai/dsh-fs'
import LocalFileSystem from '@deepseek-ai/dsh-fs-local'
import type { SandboxExecutionPolicy } from '@deepseek-ai/dsh-sandbox'
import { validateJsonSchemaValue, type ToolOutputDefinition } from '@deepseek-ai/dsh-tools'
import { apply } from '../src/host.ts'

export interface Listed {
  total: number
  folders: string[]
  notes: { path: string; title: string; snippet: string; folder?: string; workspace?: string; updated: string; pinned: boolean; deleted?: string }[]
}
interface Commented {
  readonly comments?: readonly { readonly id: string; readonly passage?: string; readonly turn: string; readonly messages: readonly { readonly by: string; readonly text: string; readonly outcome?: string; readonly options?: string[] }[] }[]
  readonly id?: string
  readonly left?: number
}
type Header = { origin?: string; parentSession?: string }
type Execution = { agent: { session: { id: string; header: Header } }; signal: AbortSignal; toolStep?: object; parent?: object }
type Tool = { name: string; execute(args: object, exec: Execution): Promise<unknown>; output: Pick<ToolOutputDefinition, 'schema' | 'presentationMeta'> & { render(args: object, value: unknown): { text: string }[] } }
type Handler = (request: IncomingMessage, response: ServerResponse, peer: object) => Promise<void>

const cleanups: (() => Promise<void>)[] = []
after(async () => { for (const cleanup of cleanups) await cleanup() })

/** @param last - the `base` of another one, to start dsh once more with the files of that. */
export async function setup(last?: string) {
  const base = last ?? await realpath(await mkdtemp(join(tmpdir(), 'agent-note-')))
  /** The workspace of every Session. */
  const root = join(base, 'workspace')
  await mkdir(root, { recursive: true })
  process.env.DSH_HOME = join(base, 'home')
  const ctx = new Context()
  const tools = new Map<string, Tool>()
  /** What every Session may write. */
  const policy: SandboxExecutionPolicy = { mode: 'workspace-write', workspaceRoot: root }
  const workspaces: { path: string; title: string }[] = []
  const peer = { principal: { kind: 'owner' } }
  let handler: Handler | undefined
  const provide = (name: string, value: object): void => { ctx.provide(name as never, value as never) }
  provide('tools', { register: (tool: Tool) => { tools.set(tool.name, tool) }, get: (name: string) => tools.get(name) })
  provide('workspaceFiles', { scopeOf: async (id: string) => id === 'unknown' ? undefined : { workspaceRoot: root } })
  provide('workspaceRegistry', { list: () => workspaces })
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

  /** @param header - set for one that another session has started, or that takes the place of another. */
  const session = (id: string, header: Header = {}) => {
    const exec: Execution = { agent: { session: { id, header } }, signal: new AbortController().signal }
    const report = (type: string): void => { ctx.emit('session/event', exec.agent.session as never, { type, data: { turn: 1 } } as never) }
    const stops = (): void => { report('turn/end') }
    const call = async <T>(name: string, args: object): Promise<T> => {
      const { execute, output } = tools.get(name)!
      const value = await execute(args, exec)
      // dsh turns any other result into a failure.
      assert.deepEqual(validateJsonSchemaValue(output.schema, value), [], name)
      return value as T
    }
    const observe = async (target: FsTarget): Promise<void> => {
      const info = await ctx.fs.stat(target)
      ctx.emit('fs/observed', target, info === undefined ? { kind: 'absent' } : { kind: 'present', version: info.version }, exec)
    }
    return {
      call,
      /**
       * A turn begins with what the user, or anybody else, has sent, as dsh tells of it. What an agent does comes after that.
       * @param isGoing - the turn has begun already, and this comes in the middle of it.
       * @returns what ends it, whether it is done, was stopped or has failed.
       */
      hears: async (text: string, kind = 'user', isGoing = false): Promise<() => void> => {
        if (!isGoing) report('turn/start')
        const messages = [{ role: 'user', source: { kind }, content: [{ type: 'text', text }] }]
        const enter = async () => ({ kind: 'enter', messages })
        await ctx.waterfall('agent/pre-step', { agent: exec.agent, messages, turn: 1, step: 1, signal: exec.signal } as never, enter as never)
        return stops
      },
      stops,
      /** The model answers once more: what it calls from now on, it calls after it has read the results so far. */
      nextStep: (): void => { exec.toolStep = {} },
      /** What a program calls. The model gets only what the program puts out, which may be nothing. */
      inProgram: async <T>(run: () => Promise<T>): Promise<T> => {
        exec.parent = {}
        try {
          return await run()
        } finally {
          delete exec.parent
        }
      },
      write: (name: string, content: string) => call<{ operation: string; path: string }>('note_write', { name, content }),
      edit: (path: string, old_string: string, new_string: string, replace_all?: boolean) =>
        call<{ path: string; count: number }>('note_edit', { path, old_string, new_string, ...replace_all === undefined ? {} : { replace_all } }),
      manage: (action: string, args: object) => call<{ path?: string; address?: string; trashed?: number }>('note_manage', { action, ...args }),
      list: (args: object = {}) => call<Listed>('note_list', args),
      /** What the built-in read tool reports after reading a file. */
      read: async (file: string | FsTarget) => observe(typeof file === 'string' ? await ctx.fs.resolve(file, { cwd: root }) : file),
      /** What the built-in edit and write tools do. Every call of a tool has an execution of its own. */
      builtIn: async (file: string, change: { oldString: string; newString: string } | string) => {
        const own = { ...exec }
        const target = await ctx.fs.resolve(file, { cwd: root })
        const version = typeof change === 'string'
          ? (await ctx.fs.writeText(target, change, await ctx.waterfall('fs/write-intent', target, own, () => undefined))).version
          : (await ctx.fs.editText(target, { ...change, replaceAll: false }, await ctx.waterfall('fs/edit-intent', target, own, () => undefined))).version
        ctx.emit('fs/observed', target, { kind: 'present', version }, own)
      },
      comment: (action: string, path: string, args: object = {}) => call<Commented>('note_comment', { action, path, ...args }),
      /** The guards the built-in tools ask for. */
      editIntent: (target: FsTarget) => ctx.waterfall('fs/edit-intent', target, exec, () => undefined),
      /** The one for a file that a patch changes. */
      patchIntent: (target: FsTarget, input: string) => ctx.waterfall('fs/edit-intent', target, { ...exec, name: 'apply_patch', arguments: { input } }, () => undefined),
      writeIntent: (target: FsTarget) => ctx.waterfall('fs/write-intent', target, exec, () => undefined),
      deleteIntent: (target: FsTarget) => ctx.waterfall('fs/delete-intent', target, exec, () => undefined),
    }
  }
  return {
    base, root, ctx, policy, session, workspaces, peer,
    /** What a model reads of a tool's result outside programs. */
    shown: (name: string, args: object, value: unknown): string => tools.get(name)!.output.render(args, value).map(({ text }) => text).join('\n'),
    /** What is kept beside that result, for conversations to show. */
    onRecord: (name: string, args: object, value: unknown): unknown => tools.get(name)!.output.presentationMeta!(args, value as never),
    toolNames: () => [...tools.keys()],
    /** Another plugin adds a tool. */
    addTool: (name: string): void => { ctx.tools.register({ name } as never) },
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/agent-note/api`,
    file: (name: string) => join(root, '.dsh/notes', `${name}.md`),
    target: (path: string) => ctx.fs.resolve(path, { cwd: root }),
  }
}

export const code = (expected: string) => (error: unknown) => (error as { code?: string }).code === expected
