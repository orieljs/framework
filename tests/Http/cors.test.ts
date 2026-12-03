import { ConfigRepository, ExceptionHandler, HttpKernel, MiddlewareCallbacks, Router, type MiddlewareConfigurator } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { Application } from '@orieljs/foundation'
import { applyMiddlewareCallbacks, HandleCors, HttpServiceProvider, type Kernel } from '@orieljs/http'
import { PipelineServiceProvider } from '@orieljs/pipeline'
import { BaseRouter } from '@orieljs/routing'
import { afterEach, describe, expect, test } from 'vitest'
import { recordingHandler } from '../Routing/support'

afterEach(() => Container.setInstance(undefined))

async function setup(cors?: Record<string, unknown>) {
  const app = new Application('/tmp/oriel-cors')
  app.instance(ConfigRepository, new Repository(cors === undefined ? {} : { cors }))
  await app.register(PipelineServiceProvider)
  const router = new BaseRouter(app)
  app.instance(Router, router)
  await app.register(HttpServiceProvider)
  app.instance(ExceptionHandler, recordingHandler())
  router.get('/api/users', () => ({ users: [] }))
  router.post('/api/users', () => {
    throw Object.assign(new Error('The name field is required.'), { status: 422 })
  })
  router.get('/api/moved', () => Response.redirect('http://localhost/api/users', 302))
  router.get('/dashboard', () => 'web')
  return { app, router, kernel: app.make(HttpKernel) as Kernel }
}

const get = (path: string, origin = 'https://app.example.com') =>
  new Request(`http://localhost${path}`, { headers: { Origin: origin } })

const preflight = (path: string, origin = 'https://app.example.com') =>
  new Request(`http://localhost${path}`, {
    method: 'OPTIONS',
    headers: { Origin: origin, 'Access-Control-Request-Method': 'post', 'Access-Control-Request-Headers': 'content-type, x-token' },
  })

const corsHeaders = (response: Response) => [...response.headers.keys()].filter((name) => name.startsWith('access-control-'))

describe('HandleCors', () => {
  test('a preflight to api/* answers 204 with Allow-Origin *, the asked method and headers, Max-Age 0 and Vary: Access-Control-Request-Method', async () => {
    const { app } = await setup()
    const response = await app.handle(preflight('/api/users'))
    expect(response.status).toBe(204)
    expect(response.headers.get('access-control-allow-origin')).toBe('*')
    expect(response.headers.get('access-control-allow-methods')).toBe('POST')
    expect(response.headers.get('access-control-allow-headers')).toBe('content-type, x-token')
    expect(response.headers.get('access-control-max-age')).toBe('0')
    expect(response.headers.get('vary')).toContain('Access-Control-Request-Method')
    expect(response.headers.get('access-control-allow-credentials')).toBeNull()
  })

  test("an api/* response carries Allow-Origin *; a web route's carries no Access-Control header", async () => {
    const { app } = await setup()
    const api = await app.handle(get('/api/users'))
    expect([api.status, api.headers.get('access-control-allow-origin')]).toEqual([200, '*'])
    const web = await app.handle(get('/dashboard'))
    expect(web.status).toBe(200)
    expect(corsHeaders(web)).toEqual([])
    expect(corsHeaders(await app.handle(preflight('/dashboard')))).toEqual([])
  })

  test('an error on api/* (a 404, a 422) still carries the headers', async () => {
    const { app } = await setup()
    const missing = await app.handle(get('/api/nothing-here'))
    expect([missing.status, missing.headers.get('access-control-allow-origin')]).toEqual([404, '*'])
    const invalid = await app.handle(new Request('http://localhost/api/users', { method: 'POST', headers: { Origin: 'https://app.example.com' } }))
    expect([invalid.status, invalid.headers.get('access-control-allow-origin')]).toEqual([422, '*'])
  })

  test('a response whose headers are immutable gets them on a copy', async () => {
    const { app } = await setup()
    const moved = await app.handle(get('/api/moved'))
    expect([moved.status, moved.headers.get('location'), moved.headers.get('access-control-allow-origin')]).toEqual([
      302,
      'http://localhost/api/users',
      '*',
    ])
  })

  test('an allowed origin is echoed with Vary: Origin, another gets no Allow-Origin', async () => {
    const { app } = await setup({
      allowed_origins: ['https://app.example.com', '*.example.org'],
      allowed_origins_patterns: ['^https://preview-\\d+\\.example\\.net$', /^https:\/\/local\.test$/],
    })
    for (const origin of ['https://app.example.com', 'https://docs.example.org', 'https://preview-12.example.net', 'https://local.test']) {
      const response = await app.handle(get('/api/users', origin))
      expect([origin, response.headers.get('access-control-allow-origin')]).toEqual([origin, origin])
      expect(response.headers.get('vary')).toContain('Origin')
    }
    const other = await app.handle(get('/api/users', 'https://evil.example.com'))
    expect(other.headers.get('access-control-allow-origin')).toBeNull()
    expect(other.headers.get('vary')).toContain('Origin')
    const refused = await app.handle(preflight('/api/users', 'https://evil.example.com'))
    expect(refused.status).toBe(204)
    expect(corsHeaders(refused)).toEqual([])
  })

  test('a single allowed origin is sent as it is', async () => {
    const { app } = await setup({ allowed_origins: ['https://app.example.com'] })
    const response = await app.handle(get('/api/users', 'https://other.example.com'))
    expect(response.headers.get('access-control-allow-origin')).toBe('https://app.example.com')
  })

  test('supports_credentials echoes the origin, never *, with Allow-Credentials: true', async () => {
    const { app } = await setup({ supports_credentials: true })
    const response = await app.handle(get('/api/users'))
    expect(response.headers.get('access-control-allow-origin')).toBe('https://app.example.com')
    expect(response.headers.get('access-control-allow-credentials')).toBe('true')
    expect(response.headers.get('vary')).toContain('Origin')
  })

  test('exposed_headers and max_age are sent', async () => {
    const { app } = await setup({ exposed_headers: ['X-Total', 'X-Page'], max_age: 600, allowed_methods: ['GET', 'POST'], allowed_headers: ['Content-Type'] })
    const response = await app.handle(get('/api/users'))
    expect(response.headers.get('access-control-expose-headers')).toBe('X-Total, X-Page')
    const asked = await app.handle(preflight('/api/users'))
    expect(asked.headers.get('access-control-max-age')).toBe('600')
    expect(asked.headers.get('access-control-allow-methods')).toBe('GET, POST')
    expect(asked.headers.get('access-control-allow-headers')).toBe('Content-Type')
  })

  test('with no cors config the defaults apply', async () => {
    const { app } = await setup()
    expect(app.make(ConfigRepository).get('cors')).toEqual({
      paths: ['api/*'],
      allowed_methods: ['*'],
      allowed_origins: ['*'],
      allowed_origins_patterns: [],
      allowed_headers: ['*'],
      exposed_headers: [],
      max_age: 0,
      supports_credentials: false,
    })
  })

  test('paths: [] sends none', async () => {
    const { app } = await setup({ paths: [] })
    expect(corsHeaders(await app.handle(get('/api/users')))).toEqual([])
  })

  test('m.remove(HandleCors) sends none', async () => {
    const { app, kernel } = await setup()
    expect(kernel.getGlobalMiddleware()[0]).toBe(HandleCors)
    app.instance(MiddlewareCallbacks, [(m: unknown) => void (m as MiddlewareConfigurator).remove(HandleCors)])
    applyMiddlewareCallbacks(app, kernel)
    expect(corsHeaders(await app.handle(get('/api/users')))).toEqual([])
  })
})

describe('errors raised while the request is read', () => {
  const big = (path: string) =>
    new Request(`http://localhost${path}`, {
      method: 'POST',
      headers: { Origin: 'https://app.example.com', 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'x'.repeat(64) }),
    })

  test('a body over http.max_body_size on api/* answers 413 with the CORS headers', async () => {
    const { app } = await setup()
    app.make(ConfigRepository).set('http.max_body_size', 16)
    const response = await app.handle(big('/api/users'))
    expect([response.status, response.headers.get('access-control-allow-origin')]).toEqual([413, '*'])
  })

  test('a query nested 65 levels on api/* answers 400 with them', async () => {
    const { app } = await setup()
    const response = await app.handle(get(`/api/users?a${'[x]'.repeat(65)}=1`))
    expect([response.status, response.headers.get('access-control-allow-origin')]).toEqual([400, '*'])
  })

  // Guards (Review Focus 5).
  test("a web path's 413 gets none, nor does an api one after m.remove(HandleCors)", async () => {
    const { app, kernel } = await setup()
    app.make(ConfigRepository).set('http.max_body_size', 16)
    expect(corsHeaders(await app.handle(big('/dashboard')))).toEqual([])
    kernel.removeMiddleware(HandleCors)
    expect(corsHeaders(await app.handle(big('/api/users')))).toEqual([])
  })

  test('a cors config that throws leaves the 413 as it is', async () => {
    const { app } = await setup({ allowed_origins: ['https://a.test', 'https://b.test'], allowed_origins_patterns: ['('] })
    app.make(ConfigRepository).set('http.max_body_size', 16)
    const response = await app.handle(big('/api/users'))
    expect([response.status, corsHeaders(response)]).toEqual([413, []])
  })
})
