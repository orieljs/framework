import type { Application } from '@orieljs/contracts'
import { setClientAddress } from '../clientAddress'
import { HttpServerError } from '../errors'
import { plainServerError } from '../Kernel'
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
  let markClosed: () => void = () => undefined
  const closed = new Promise<void>((resolve) => (markClosed = resolve))

  const server = bun.serve({
    port: options.port,
    hostname: options.hostname,
    // Bun closes a connection idle for 10 seconds by default, a slow page included; 255 is the most it allows.
    idleTimeout: options.requestTimeout === 0 ? 0 : Math.min(options.requestTimeout, 255),
    async fetch(request, current) {
      setClientAddress(request, current.requestIP(request)?.address)
      const response = await handleSafely(app, request, options.publicPath)
      // Bun has no "response sent" hook: terminate on the next tick.
      setTimeout(() => void terminateRequest(app, request, response), 0)
      return response
    },
    error(error) {
      console.error(error)
      return plainServerError()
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
    close,
    closed,
  }
}
