/** A Host for the tests: the real event system, local filesystem and HTTP; only dsh's other services are stand-ins. */
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after } from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import LocalFileSystem from '@deepseek-ai/dsh-fs-local'
import { apply } from '../src/host.ts'
import { API } from '../src/both/contract.ts'

type Handler = (request: IncomingMessage, response: ServerResponse, peer: object) => Promise<void>

export interface Answer { status: number; text?: string; version?: string; readOnly?: boolean; code?: string }

const cleanups: (() => Promise<void>)[] = []

after(async () => { for (const cleanup of cleanups) await cleanup() })

export async function setup() {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'md-editor-')))
  const root = join(base, 'workspace')
  await mkdir(join(root, 'docs'), { recursive: true })
  const ctx = new Context()
  const peer = { principal: { kind: 'owner' } }
  let handler: Handler | undefined
  const provide = (name: string, value: object): void => { ctx.provide(name as never, value as never) }
  provide('workspaceFiles', { scopeOf: async (id: string) => id === 'a' ? { workspaceRoot: root } : undefined })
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
  const call = async (path: string, init: RequestInit = {}, session = 'a', endpoint = 'file'): Promise<Answer> => {
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${API}/${endpoint}?${new URLSearchParams({ session, path })}`, init)
    return { status: response.status, ...await response.json() as object }
  }
  return { base, root, peer, get: call, put: (path: string, body: object) => call(path, { method: 'PUT', body: JSON.stringify(body) }) }
}
