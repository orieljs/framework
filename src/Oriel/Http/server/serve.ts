import type { Application } from '@orieljs/contracts'
import { bunRuntime, serveBun } from './bun'
import { serveNode } from './node'
import type { ResolvedServeOptions, Runtime, RunningServer, ServeOptions } from './types'

export function detectRuntime(): Runtime {
  return bunRuntime() !== undefined ? 'bun' : 'node'
}

const set = (value: string | undefined) => (value === undefined || value === '' ? undefined : value)

/** The address serve() listens on without a hostname: HOST, then SERVER_HOST (Laravel's serve), then 127.0.0.1. */
export function defaultHostname(): string {
  return set(process.env.HOST) ?? set(process.env.SERVER_HOST) ?? '127.0.0.1'
}

/** Boots the app and serves it with node:http or Bun.serve (public/index.ts: `await serve(app)`). */
export async function serve(app: Application, options: ServeOptions = {}): Promise<RunningServer> {
  const resolved: ResolvedServeOptions = {
    port: options.port ?? Number(process.env.PORT ?? process.env.SERVER_PORT ?? 8000),
    hostname: options.hostname ?? defaultHostname(),
    signals: options.signals ?? true,
    shutdownTimeout: options.shutdownTimeout ?? 10_000,
    keepAliveTimeout: options.keepAliveTimeout ?? 65,
    requestTimeout: options.requestTimeout ?? 300,
    ...(options.publicPath !== false && { publicPath: options.publicPath ?? app.publicPath() }),
  }
  await app.boot()
  const runtime = options.runtime ?? detectRuntime()
  const server = runtime === 'bun' ? await serveBun(app, resolved) : await serveNode(app, resolved)
  const onListen = options.onListen ?? ((running: RunningServer) => console.log(`Server running on [${running.url}].`))
  onListen(server)
  return server
}
