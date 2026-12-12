import type { HttpKernel, RequestSource } from '@orieljs/contracts'
import { HttpResponse } from '@orieljs/support'

type Handler = (request: Request) => unknown

/** A stand-in Http kernel for tests: exact "METHOD /path" matching only. */
export class ClosureKernel implements HttpKernel {
  private readonly routes = new Map<string, Handler>()

  on(method: string, path: string, handler: Handler): this {
    this.routes.set(`${method.toUpperCase()} ${path}`, handler)
    return this
  }

  async handleSource(source: RequestSource): Promise<HttpResponse> {
    return HttpResponse.from(await this.handle(source.toWeb()))
  }

  async handle(request: Request): Promise<Response> {
    const handler = this.routes.get(`${request.method} ${new URL(request.url).pathname}`)
    if (!handler) return new Response('Not Found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } })
    return toResponse(await handler(request))
  }
}

function toResponse(output: unknown): Response {
  if (output instanceof Response) return output
  if (output === undefined || output === null) return new Response(null, { status: 204 })
  if (typeof output === 'string') return new Response(output, { headers: { 'content-type': 'text/html; charset=utf-8' } })
  return Response.json(output)
}
