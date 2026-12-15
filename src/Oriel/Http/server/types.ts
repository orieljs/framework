import { HttpKernel, type Application, type HttpResponse, type RequestSource } from '@orieljs/contracts'
import { endProcess } from '@orieljs/support'
import { plainServerError } from '../Kernel'
import { webSource } from '../webSource'
import type { PublicFiles } from './static'

export type Runtime = 'node' | 'bun'

export interface ServeOptions {
  /** Default: PORT, then SERVER_PORT, then 8000 (Laravel's serve). 0 picks a free port. */
  port?: number
  /** Default: HOST, then SERVER_HOST, then 127.0.0.1 (`HOST=0.0.0.0` in a container). */
  hostname?: string
  /** Seconds an idle keep-alive connection stays open (Node). Default: 65, past common load balancers' 60. */
  keepAliveTimeout?: number
  /** Seconds a request may take, headers and body (Node), or stay idle (Bun, at most 255). Default: 300; 0 is none. */
  requestTimeout?: number
  /** Close gracefully on SIGINT/SIGTERM, then exit. Default: true. */
  signals?: boolean
  /** How long close() waits for in-flight requests before cutting connections (ms). Default: 10000. */
  shutdownTimeout?: number
  /** Default: detected (Bun when globalThis.Bun exists). */
  runtime?: Runtime
  /** Called once listening. Default: prints "Server running on [url]." */
  onListen?: (server: RunningServer) => void
  /** Serve existing files from this directory before the app (Laravel's server.php). Default: app.publicPath(); false turns it off. */
  publicPath?: string | false
  /**
   * Processes to serve with: 1 (the default) is this one; more, or 'auto' (one per core), makes this process their
   * `node:cluster` primary, and each worker boots the app and serves. Bun spreads connections across processes on
   * Linux only, so elsewhere Bun serves with one.
   */
  workers?: number | 'auto'
}

export interface ResolvedServeOptions {
  readonly port: number
  readonly hostname: string
  readonly signals: boolean
  readonly shutdownTimeout: number
  readonly keepAliveTimeout: number
  readonly requestTimeout: number
  /** Where public files are served from, or undefined when turned off. */
  readonly publicPath?: string
  /** The processes serving: 1, or the workers of a `node:cluster` primary. */
  readonly workers: number
}

export interface RunningServer {
  readonly runtime: Runtime
  readonly hostname: string
  readonly port: number
  /** 'http://127.0.0.1:8000' */
  readonly url: string
  /** The processes serving: 1, or the primary's workers. */
  readonly workers: number
  /** Stops accepting connections, waits for in-flight requests (up to shutdownTimeout), then resolves. */
  close(): Promise<void>
  /** Resolves once the server has closed. */
  readonly closed: Promise<void>
}

/** HttpKernel.terminate() after the response went out (Laravel's terminable middleware). Never throws. */
export async function terminateRequest(app: Application, request: Request | RequestSource, response: Response | HttpResponse): Promise<void> {
  try {
    if (!app.bound(HttpKernel)) return
    const kernel = app.make(HttpKernel)
    // A kernel without handleSource() answered the source's web Request, so its terminate() gets that one.
    const handled = kernel.handleSource === undefined && !(request instanceof Request) ? request.toWeb() : request
    await kernel.terminate?.(handled, response)
  } catch (error) {
    console.error(error)
  }
}

/** A public file when one matches, else app.handle(), turning a crash outside the kernel into a plain 500 (Bun's). */
export async function handleSafely(app: Application, request: Request, files?: PublicFiles): Promise<Response> {
  try {
    if (files !== undefined) {
      const file = await files.serve(webSource(request))
      if (file !== undefined) return file.toWeb()
    }
    return await app.handle(request)
  } catch (error) {
    console.error(error)
    return plainServerError().toWeb()
  }
}

/** handleSafely() for a request source (Node's server): Oriel's response, no web objects made. */
export async function handleSourceSafely(app: Application, source: RequestSource, files?: PublicFiles): Promise<HttpResponse> {
  try {
    if (files !== undefined) {
      const file = await files.serve(source)
      if (file !== undefined) return file
    }
    return await app.handleSource(source)
  } catch (error) {
    console.error(error)
    return plainServerError()
  }
}

/**
 * SIGINT/SIGTERM → close() → app.shutdown() (database pools, Redis clients, log files) → the process ends with
 * code 0. The listeners go away when the server closes.
 */
export function exitOnSignals(close: () => Promise<void>, closed: Promise<void>, app: Application): void {
  const onSignal = () => {
    void close()
      .then(() => app.shutdown())
      .then(() => endProcess(0))
  }
  process.once('SIGINT', onSignal)
  process.once('SIGTERM', onSignal)
  void closed.then(() => {
    process.off('SIGINT', onSignal)
    process.off('SIGTERM', onSignal)
  })
}

export const displayHost = (hostname: string): string => (hostname.includes(':') ? `[${hostname}]` : hostname)
