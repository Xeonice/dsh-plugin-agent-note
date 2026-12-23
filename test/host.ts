/** A Host for the tests: the real event system, local filesystem and HTTP; only dsh's other services are stand-ins. */
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after } from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import type { FsTarget } from '@deepseek-ai/dsh-fs'
import LocalFileSystem from '@deepseek-ai/dsh-fs-local'
import { apply } from '../src/index.ts'
import { CONFIRM_LABEL } from '../src/shared.ts'

export type Review = { decision: string; changed: boolean; content?: string; feedback?: string }
type Execution = { agent: { session: { id: string } }; signal: AbortSignal; concludeTurn(): void }
type Tool = { name: string; execute(args: object, exec: Execution): Promise<unknown> }
type Reply = { selected: string[]; custom?: string }
type Handler = (request: IncomingMessage, response: ServerResponse, peer: object) => Promise<void>

const cleanups: (() => Promise<void>)[] = []
after(async () => { for (const cleanup of cleanups) await cleanup() })

export async function setup() {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'agent-note-')))
  /** The workspace of every Session. */
  const root = join(base, 'workspace')
  await mkdir(root)
  process.env.DSH_HOME = join(base, 'home')
  const ctx = new Context()
  const tools = new Map<string, Tool>()
  /** What the user does while a review waits. */
  const user = { reply: async (): Promise<Reply> => ({ selected: [CONFIRM_LABEL] }) }
  const workspaces: { path: string; title: string }[] = []
  const peer = { principal: { kind: 'owner' } }
  let handler: Handler | undefined
  const provide = (name: string, value: object): void => { ctx.provide(name as never, value as never) }
  provide('tools', { register: (tool: Tool) => { tools.set(tool.name, tool) } })
  provide('workspaceFiles', { scopeOf: async (id: string) => id === 'unknown' ? undefined : { workspaceRoot: root } })
  provide('workspaceRegistry', { list: () => workspaces })
  provide('sandboxPolicy', { resolve: () => undefined })
  provide('userQuestions', {
    ask: async ({ questions }: { questions: { id: string }[] }) => ({ answers: [{ id: questions[0]?.id, ...await user.reply() }] }),
  })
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

  const session = (id: string) => {
    const state = { concluded: false }
    const exec: Execution = { agent: { session: { id } }, signal: new AbortController().signal, concludeTurn: () => { state.concluded = true } }
    const call = <T>(name: string, args: object): Promise<T> => (tools.get(name) as Tool).execute(args, exec) as Promise<T>
    return {
      state, exec,
      write: (name: string, content: string) => call<{ operation: string; path: string }>('note_write', { name, content }),
      review: (name: string) => call<Review>('note_review', { name, question: 'ok?' }),
      delete: (name: string) => call<{ path: string }>('note_delete', { name }),
      /** What the built-in read tool reports after reading a file. */
      read: async (target: FsTarget) => {
        const info = await ctx.fs.stat(target)
        ctx.emit('fs/observed', target, info === undefined ? { kind: 'absent' } : { kind: 'present', version: info.version }, exec)
      },
      /** The guards the built-in tools ask for. */
      editIntent: (target: FsTarget) => ctx.waterfall('fs/edit-intent', target, exec, () => undefined),
      writeIntent: (target: FsTarget) => ctx.waterfall('fs/write-intent', target, exec, () => undefined),
      deleteIntent: (target: FsTarget) => ctx.waterfall('fs/delete-intent', target, exec, () => undefined),
    }
  }
  return {
    base, root, user, session, workspaces, peer,
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/agent-note/api`,
    file: (name: string) => join(root, '.dsh/notes', `${name}.md`),
    target: (path: string) => ctx.fs.resolve(path, { cwd: root }),
  }
}

export const code = (expected: string) => (error: unknown) => (error as { code?: string }).code === expected
