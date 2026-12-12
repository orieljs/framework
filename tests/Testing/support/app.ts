import { HttpResponse } from '@orieljs/support'
import { join } from 'node:path'
import { ConfigRepository, ExceptionHandler, HttpKernel, HttpRequest, type Application, type Encrypter, type RequestSource } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { TestCase } from '@orieljs/testing'
import { afterEach, beforeEach } from 'vitest'

export type Handler = (request: Request) => HttpResponse | Response | Promise<HttpResponse | Response>

/** A tiny HttpKernel for Testing's own tests: exact METHOD + path routes, and a record of what it saw. */
export class RouteKernel implements HttpKernel {
  readonly routes = new Map<string, Handler>()
  readonly handled: Request[] = []
  readonly terminated: Array<[Request, HttpResponse | Response]> = []

  on(method: string, path: string, handler: Handler): this {
    this.routes.set(`${method} ${path}`, handler)
    return this
  }

  /** Like Http's kernel: binds a (tiny) HttpRequest in the scope first, and renders errors via the ExceptionHandler. */
  async handleSource(source: RequestSource): Promise<HttpResponse> {
    return HttpResponse.from(await this.handle(source.toWeb()))
  }

  async handle(request: Request): Promise<Response> {
    this.handled.push(request)
    const scope = currentContainer()!
    let resolver: (guard?: string) => unknown = () => undefined
    scope.instance(HttpRequest, { raw: request, setUserResolver: (r: typeof resolver) => void (resolver = r), user: async (guard?: string) => resolver(guard) } as unknown as HttpRequest)
    const handler = this.routes.get(`${request.method} ${new URL(request.url).pathname}`)
    try {
      if (handler === undefined) return new Response('Not Found', { status: 404 })
      const answer = await handler(request)
      return answer instanceof Response ? answer : answer.toWeb()
    } catch (error) {
      if (!scope.bound(ExceptionHandler)) return new Response('Server Error', { status: 500 })
      return (await scope.make(ExceptionHandler).render(request, error)).toWeb()
    }
  }

  async terminate(request: Request, response: HttpResponse | Response): Promise<void> {
    this.terminated.push([request, response])
  }
}

/** Reversible "encryption" with the Encrypter contract's shape, so cookie encryption is observable. */
export class FakeEncrypter implements Encrypter {
  encrypt(value: unknown, serialize = true): string {
    return `enc:${Buffer.from(serialize ? JSON.stringify(value) : String(value)).toString('base64')}`
  }
  decrypt<T = unknown>(payload: string, unserialize = true): T {
    if (!payload.startsWith('enc:')) throw new Error('The payload is invalid.')
    const text = Buffer.from(payload.slice(4), 'base64').toString()
    return (unserialize ? JSON.parse(text) : text) as T
  }
  encryptString(value: string): string {
    return this.encrypt(value, false)
  }
  decryptString(payload: string): string {
    return this.decrypt(payload, false)
  }
  getKey(): Uint8Array {
    return new Uint8Array(32).fill(7)
  }
}

/** Test case for Testing's own tests: a real Application (fixtures/app) with a RouteKernel bound per test. */
export class KernelTest extends TestCase {
  static override hooks = { beforeEach, afterEach }
  kernel = new RouteKernel()

  protected override basePath(): string {
    return join(import.meta.dirname, '../fixtures/app')
  }

  protected override defineEnvironment(app: Application): void | Promise<void> {
    this.kernel = new RouteKernel()
    app.instance(HttpKernel, this.kernel)
    app.make(ConfigRepository).set('app.url', 'http://oriel.test')
  }
}
