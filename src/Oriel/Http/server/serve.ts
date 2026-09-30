import type { Application } from '@orieljs/contracts'
import { bunRuntime, serveBun } from './bun'
import { serveNode } from './node'
import type { ResolvedServeOptions, Runtime, RunningServer, ServeOptions } from './types'

export function detectRuntime(): Runtime {
  return bunRuntime() !== undefined ? 'bun' : 'node'
}

/** Boots the app and serves it with node:http or Bun.serve (public/index.ts: `await serve(app)`). */
export async function serve(app: Application, options: ServeOptions = {}): Promise<RunningServer> {
  const resolved: ResolvedServeOptions = {
    port: options.port ?? Number(process.env.PORT ?? process.env.SERVER_PORT ?? 8000),
    hostname: options.hostname ?? '127.0.0.1',
    signals: options.signals ?? true,
    shutdownTimeout: options.shutdownTimeout ?? 10_000,
    ...(options.publicPath !== false && { publicPath: options.publicPath ?? app.publicPath() }),
  }
  await app.boot()
  const runtime = options.runtime ?? detectRuntime()
  const server = runtime === 'bun' ? await serveBun(app, resolved) : await serveNode(app, resolved)
  const onListen = options.onListen ?? ((running: RunningServer) => console.log(`Server running on [${running.url}].`))
  onListen(server)
  return server
}
