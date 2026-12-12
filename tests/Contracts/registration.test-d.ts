import type { HttpResponse } from '@orieljs/contracts'
import type {
  BatchRepository,
  ClosureCommand,
  Command,
  ConsoleKernel,
  Content,
  CurrentRoute,
  DatabaseConnection,
  ErrorKind,
  HttpRequest,
  Middleware,
  MiddlewareReference,
  QueuePayload,
  Router,
  Rules,
} from '@orieljs/contracts'
import { expectTypeOf, test } from 'vitest'

class Greet implements Command {
  readonly signature = 'greet {name}'
  readonly description = 'Say hello'
  handle() {}
}
class Authenticate implements Middleware {
  async handle(_request: HttpRequest, next: (r: HttpRequest) => Promise<HttpResponse | Response>) {
    return next(_request)
  }
}

test('components can register console commands (classes, instances and closures)', () => {
  const kernel = {} as ConsoleKernel
  expectTypeOf(kernel.register).toBeCallableWith(Greet, new Greet())
  const inspire = kernel.command('inspire', function () {
    this.comment('Simplicity is the ultimate sophistication.')
    expectTypeOf(this.option('force')).toEqualTypeOf<string | boolean | string[] | undefined>()
  })
  expectTypeOf(inspire).toEqualTypeOf<ClosureCommand>()
  expectTypeOf(inspire.purpose('Display an inspiring quote')).toEqualTypeOf<ClosureCommand>()
})

test('components can register middleware aliases and groups on the router', () => {
  const router = {} as Router
  expectTypeOf(router.aliasMiddleware('auth', Authenticate)).toEqualTypeOf<Router>()
  expectTypeOf(router.middlewareGroup('web', ['auth', Authenticate])).toEqualTypeOf<Router>()
  expectTypeOf(router.pushMiddlewareToGroup('web', Authenticate)).toEqualTypeOf<Router>()
  expectTypeOf(router.getMiddlewareGroups()).toEqualTypeOf<Record<string, MiddlewareReference[]>>()
})

test('requests validate against rules and return typed data', () => {
  const request = {} as HttpRequest
  const rules: Rules = { title: 'required|string' }
  expectTypeOf(request.validate({ title: 'required|string', tags: ['array'] })).resolves.toEqualTypeOf<{ title: string; tags?: unknown[] }>()
  expectTypeOf(request.validate(rules)).resolves.toEqualTypeOf<Record<string, unknown>>()
})

test('routers dispatch requests and expose the matched route', () => {
  const router = {} as Router
  expectTypeOf(router.dispatch).parameter(0).toEqualTypeOf<HttpRequest>()
  expectTypeOf(router.dispatch).returns.resolves.toEqualTypeOf<HttpResponse>()
  expectTypeOf(router.get('/orders/{id}', 'show')).toEqualTypeOf(router.get('/', () => 'ok'))
  expectTypeOf<CurrentRoute['parameters']>().toEqualTypeOf<Record<string, unknown>>()
})

test('requests accept decrypted cookies', () => {
  expectTypeOf<HttpRequest['setCookies']>().toEqualTypeOf<(cookies: Record<string, string>) => void>()
})

test('connections expose manual transaction control', () => {
  const connection = {} as DatabaseConnection
  expectTypeOf(connection.beginTransaction()).toEqualTypeOf<Promise<void>>()
  expectTypeOf(connection.rollBack()).toEqualTypeOf<Promise<void>>()
  expectTypeOf(connection.transactionLevel()).toEqualTypeOf<number>()
})

test('server errors, queue payload options, batches and plain-text mail are typed', () => {
  expectTypeOf<'Server'>().toMatchTypeOf<ErrorKind>()
  expectTypeOf<QueuePayload['retryUntil']>().toEqualTypeOf<number | undefined>()
  expectTypeOf<QueuePayload['failOnTimeout']>().toEqualTypeOf<boolean | undefined>()
  expectTypeOf<BatchRepository['find']>().returns.resolves.toMatchTypeOf<{ id: string } | undefined>()
  expectTypeOf<Content['textString']>().toEqualTypeOf<string | undefined>()
})
