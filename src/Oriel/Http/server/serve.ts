import cluster from 'node:cluster'
import type { Application } from '@orieljs/contracts'
import { bunRuntime, serveBun } from './bun'
import { serveNode } from './node'
import type { ResolvedServeOptions, Runtime, RunningServer, ServeOptions } from './types'
import { announceListening, isServeWorker, resolveWorkers, servePrimary, workerPort } from './workers'

export function detectRuntime(): Runtime {
  return bunRuntime() !== undefined ? 'bun' : 'node'
}

const set = (value: string | undefined) => (value === undefined || value === '' ? undefined : value)

/** The address serve() listens on without a hostname: HOST, then SERVER_HOST (Laravel's serve), then 127.0.0.1. */
export function defaultHostname(): string {
  return set(process.env.HOST) ?? set(process.env.SERVER_HOST) ?? '127.0.0.1'
}

const announce = (running: RunningServer) =>
  console.log(`Server running on [${running.url}]${running.workers > 1 ? ` with ${running.workers} workers` : ''}.`)

/**
 * Boots the app and serves it with node:http or Bun.serve (public/index.ts: `await serve(app)`). With `workers` above
 * 1, this process forks that many workers instead, each of which runs the same entry, boots the app and serves.
 */
export async function serve(app: Application, options: ServeOptions = {}): Promise<RunningServer> {
  const runtime = options.runtime ?? detectRuntime()
  let workers = resolveWorkers(options.workers)
  if (workers > 1 && runtime === 'bun' && process.platform !== 'linux') {
    console.warn('Bun spreads connections across processes on Linux only: serving with one process.')
    workers = 1
  }
  const port = options.port ?? Number(process.env.PORT ?? process.env.SERVER_PORT ?? 8000)
  const resolved: ResolvedServeOptions = {
    port: isServeWorker(workers) ? workerPort(port) : port,
    hostname: options.hostname ?? defaultHostname(),
    signals: options.signals ?? true,
    shutdownTimeout: options.shutdownTimeout ?? 10_000,
    keepAliveTimeout: options.keepAliveTimeout ?? 65,
    requestTimeout: options.requestTimeout ?? 300,
    ...(options.publicPath !== false && { publicPath: options.publicPath ?? app.publicPath() }),
    workers,
  }
  const onListen = options.onListen ?? announce
  if (workers > 1 && cluster.isPrimary) {
    const primary = await servePrimary(resolved, runtime)
    onListen(primary)
    return primary
  }
  await app.boot()
  const server = runtime === 'bun' ? await serveBun(app, resolved) : await serveNode(app, resolved)
  // A worker tells its primary, which announces the server once for all of them.
  if (isServeWorker(workers)) announceListening(server.url)
  else onListen(server)
  return server
}
