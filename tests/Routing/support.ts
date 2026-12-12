import { HttpResponse } from '@orieljs/support'
import { ExceptionHandler, HttpRequest, Router } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Application } from '@orieljs/foundation'
import { PipelineServiceProvider } from '@orieljs/pipeline'
import { BaseRouter } from '@orieljs/routing'

/**
 * A minimal HttpRequest for router tests (the real one is Http's IncomingRequest).
 * `method` may differ from the raw method, the way _method spoofing makes it.
 */
export function fakeRequest(method: string, url: string, headers: Record<string, string> = {}): HttpRequest {
  const raw = new Request(url, { method: method === 'HEAD' || method === 'GET' ? method : 'POST', headers })
  const pathname = new URL(url).pathname.replace(/^\/+|\/+$/g, '')
  const fake = {
    raw,
    method: () => method.toUpperCase(),
    path: () => (pathname === '' ? '/' : pathname),
    url: () => url.split('?')[0]!.replace(/\/+$/, ''),
    fullUrl: () => url,
    header: (name: string, fallback?: string) => raw.headers.get(name) ?? fallback,
    expectsJson: () => (raw.headers.get('accept') ?? '').includes('json'),
  }
  return fake as unknown as HttpRequest
}

/** A real Application with the pipeline and a BaseRouter bound as the Router. */
export async function makeRouterApp(): Promise<{ app: Application; router: BaseRouter }> {
  const app = new Application('/tmp/oriel-routing')
  await app.register(PipelineServiceProvider)
  const router = new BaseRouter(app)
  app.instance(Router, router)
  return { app, router }
}

/** Dispatches in a fresh request scope with the request bound, like the Http kernel does. */
export function send(
  app: Container,
  router: BaseRouter,
  method: string,
  path: string,
  headers: Record<string, string> = {},
): Promise<HttpResponse | Response> {
  const scope = app.createScope()
  const request = fakeRequest(method, `http://localhost${path}`, headers)
  scope.instance(HttpRequest, request)
  return scope.run(() => router.dispatch(request))
}

/** An ExceptionHandler that records reports and renders `{ message }` with the error's status (default 500). */
export function recordingHandler(): ExceptionHandler & { reported: unknown[] } {
  const reported: unknown[] = []
  return {
    reported,
    report: async (error) => void reported.push(error),
    shouldReport: () => true,
    render: async (_request, error) => {
      const status = (error as { status?: number }).status ?? 500
      const headers = (error as { headers?: Record<string, string> }).headers ?? {}
      return HttpResponse.from(Response.json({ message: (error as Error).message }, { status, headers }))
    },
  }
}

export { ExceptionHandler }
