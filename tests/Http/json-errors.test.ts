import {
  ConfigRepository,
  ExceptionCallbacks,
  ExceptionHandler,
  HttpKernel,
  Redirector,
  Router,
  Session,
  UrlGenerator,
  type ExceptionsConfigurator,
  type HttpRequest,
} from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { Application } from '@orieljs/foundation'
import { applyExceptionCallbacks, ErrorHandler, HttpRedirector, Kernel } from '@orieljs/http'
import { PipelineServiceProvider } from '@orieljs/pipeline'
import { BaseRouter, BaseUrlGenerator } from '@orieljs/routing'
import { afterEach, describe, expect, test } from 'vitest'
import { MemorySession } from './support'

afterEach(() => Container.setInstance(undefined))

const oriel = (kind: string, message = '', extra: Record<string, unknown> = {}) => Object.assign(new Error(message), { kind, ...extra })

/** An app whose withExceptions() callback is `configure`, with three failing routes under api/ and one outside it. */
async function setup(configure?: (exceptions: ExceptionsConfigurator) => void) {
  const app = new Application('/tmp/oriel-json-errors')
  app.instance(ConfigRepository, new Repository({ app: { url: 'http://app.test', debug: false } }))
  app.instance(ExceptionCallbacks, configure === undefined ? [] : [configure])
  await app.register(PipelineServiceProvider)
  const router = new BaseRouter(app)
  app.instance(Router, router)
  app.instance(UrlGenerator, new BaseUrlGenerator(router, app))
  app.instance(Redirector, new HttpRedirector())
  app.instance(HttpKernel, new Kernel(app))
  const handler = new ErrorHandler(app)
  applyExceptionCallbacks(app, handler)
  app.instance(ExceptionHandler, handler)
  app.scoped(Session, () => new MemorySession())
  router.get('/api/user', () => { throw oriel('Authentication', 'Unauthenticated.', { guards: ['token'] }) })
  router.post('/api/login', () => { throw oriel('Validation', '', { errors: { email: ['These credentials do not match our records.'] }, errorBag: 'default' }) })
  router.get('/api/missing', () => { throw oriel('Http', 'Gone fishing.', { status: 404 }) })
  router.get('/web/missing', () => { throw oriel('Http', 'Gone fishing.', { status: 404 }) })
  const send = (method: string, path: string, headers: Record<string, string> = {}) =>
    app.handle(new Request(`http://app.test${path}`, { method, headers }))
  return { send }
}

describe('shouldRenderJsonWhen()', () => {
  test('renders JSON when the callback says so, whatever the Accept header', async () => {
    const { send } = await setup((exceptions) => exceptions.shouldRenderJsonWhen((request) => request.is('api/*')))
    const unauthenticated = await send('GET', '/api/user')
    expect([unauthenticated.status, await unauthenticated.json()]).toEqual([401, { message: 'Unauthenticated.' }])
    const invalid = await send('POST', '/api/login')
    expect([invalid.status, await invalid.json()]).toEqual([
      422,
      { message: 'These credentials do not match our records.', errors: { email: ['These credentials do not match our records.'] } },
    ])
    const missing = await send('GET', '/api/missing')
    expect([missing.status, missing.headers.get('content-type'), await missing.json()]).toEqual([404, 'application/json', { message: 'Gone fishing.' }])
  })

  test('the callback replaces the Accept check (Laravel): false renders HTML even for JSON clients outside api/*', async () => {
    const { send } = await setup((exceptions) => exceptions.shouldRenderJsonWhen((request) => request.is('api/*')))
    const response = await send('GET', '/web/missing', { accept: 'application/json' })
    expect([response.status, response.headers.get('content-type')]).toEqual([404, 'text/html; charset=utf-8'])
  })

  test('the callback receives the request and the error', async () => {
    const seen: Array<[string, string]> = []
    const { send } = await setup((exceptions) =>
      exceptions.shouldRenderJsonWhen((request: HttpRequest, error: unknown) => {
        seen.push([request.path(), (error as Error).message])
        return false
      }),
    )
    expect((await send('GET', '/api/user')).status).toBe(302)
    expect(seen).toEqual([['api/user', 'Unauthenticated.']])
  })

  test('without a callback a request with no Accept header still gets HTML and redirects', async () => {
    const { send } = await setup()
    expect((await send('GET', '/api/user')).status).toBe(302)
    expect((await send('POST', '/api/login')).status).toBe(302)
    expect((await send('GET', '/api/missing')).headers.get('content-type')).toBe('text/html; charset=utf-8')
  })
})
