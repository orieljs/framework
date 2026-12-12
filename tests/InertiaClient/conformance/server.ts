import type { HttpResponse } from '@orieljs/contracts'
import { join } from 'node:path'
import { Application, serve, type RunningServer } from '@orieljs/framework'
import { Router, type HttpRequest, type Middleware, type Next } from '@orieljs/framework/contracts'
import { routeTable } from '@orieljs/inertia'
import type { RouteTable } from '@orieljs/inertia-client'
import { HandleInertiaRequests } from './app/app/Http/Middleware/HandleInertiaRequests'

export const CONFORMANCE_APP = join(import.meta.dirname, 'app')

/** What the server saw for one request, and what it answered. */
export interface RecordedRequest {
  method: string
  path: string
  headers: Record<string, string>
  status: number
}

const recorded: RecordedRequest[] = []

/** Global middleware that records every request (after the rest of the stack answered). */
class RecordRequests implements Middleware {
  async handle(request: HttpRequest, next: Next): Promise<HttpResponse | Response> {
    const response = await next(request)
    recorded.push({
      method: request.method(),
      path: new URL(request.raw.url).pathname,
      headers: Object.fromEntries(request.raw.headers.entries()),
      status: response.status,
    })
    return response
  }
}

export interface ConformanceServer {
  readonly url: string
  /** The named routes, for defineRoutes() in the browser. */
  readonly routes: RouteTable
  /** Requests since the last clear(), oldest first. */
  readonly requests: RecordedRequest[]
  clear(): void
  close(): Promise<void>
}

/** The conformance Oriel app on a free port: real HTTP, sessions, CSRF and HandleInertiaRequests. */
export async function startConformanceServer(): Promise<ConformanceServer> {
  const app = await Application.configure({ basePath: CONFORMANCE_APP })
    .withRouting({ web: 'routes/web.ts' })
    .withMiddleware((middleware) => {
      middleware.prepend(RecordRequests)
      middleware.web({ append: [HandleInertiaRequests] })
    })
    .create()
  const server: RunningServer = await serve(app, { port: 0, hostname: '127.0.0.1', signals: false, publicPath: false, onListen: () => undefined })
  return {
    url: server.url,
    routes: routeTable(app.make(Router).getRoutes()),
    requests: recorded,
    clear: () => void recorded.splice(0),
    close: async () => {
      await server.close()
      await app.terminate()
    },
  }
}
