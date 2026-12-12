import type { Application } from '@orieljs/contracts'
import { setClientAddress } from '../clientAddress'
import { HttpServerError } from '../errors'
import { plainServerError } from '../Kernel'
import { publicFiles } from './static'
import {
  displayHost,
  exitOnSignals,
  handleSafely,
  terminateRequest,
  type ResolvedServeOptions,
  type RunningServer,
} from './types'

/** The slice of Bun's API used here (typed locally: there is no Bun lib in the build). */
interface BunServer {
  readonly port: number
  stop(closeActiveConnections?: boolean): Promise<void> | void
  requestIP(request: Request): { address: string } | null
}
interface BunRuntime {
  serve(options: {
    port: number
    hostname: string
    idleTimeout?: number
    reusePort?: boolean
    fetch(request: Request, server: BunServer): Promise<Response>
    error(error: Error): Response
  }): BunServer
}

export function bunRuntime(): BunRuntime | undefined {
  return (globalThis as { Bun?: BunRuntime }).Bun
}

export async function serveBun(app: Application, options: ResolvedServeOptions): Promise<RunningServer> {
  const bun = bunRuntime()
  if (bun === undefined) throw new HttpServerError('Bun.serve is not available: the process is not running on Bun.')
  const files = options.publicPath === undefined ? undefined : publicFiles(options.publicPath, { live: () => !app.isProduction() })
  let markClosed: () => void = () => undefined
  const closed = new Promise<void>((resolve) => (markClosed = resolve))

  const server = bun.serve({
    port: options.port,
    hostname: options.hostname,
    // Bun closes a connection idle for 10 seconds by default, a slow page included; 255 is the most it allows.
    idleTimeout: options.requestTimeout === 0 ? 0 : Math.min(options.requestTimeout, 255),
    // A worker of serve({ workers }) shares the port with the others; the kernel spreads connections across them.
    ...(options.workers > 1 && { reusePort: true }),
    async fetch(request, current) {
      setClientAddress(request, current.requestIP(request)?.address)
      const response = await handleSafely(app, request, files)
      // Bun has no "response sent" hook: terminate on the next tick.
      setTimeout(() => void terminateRequest(app, request, response), 0)
      return response
    },
    error(error) {
      console.error(error)
      return plainServerError().toWeb()
    },
  })

  let closing: Promise<void> | undefined
  const close = () =>
    (closing ??= (async () => {
      let timer: ReturnType<typeof setTimeout> | undefined
      const forced = new Promise<void>((resolve) => {
        timer = setTimeout(() => void Promise.resolve(server.stop(true)).then(resolve), options.shutdownTimeout)
      })
      await Promise.race([Promise.resolve(server.stop(false)), forced])
      clearTimeout(timer)
      markClosed()
    })())
  if (options.signals) exitOnSignals(close, closed, app)

  return {
    runtime: 'bun',
    hostname: options.hostname,
    port: server.port,
    url: `http://${displayHost(options.hostname)}:${server.port}`,
    workers: 1,
    close,
    closed,
  }
}
