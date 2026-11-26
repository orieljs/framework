import { ConfigRepository, ExceptionHandler, HttpKernel, MiddlewareCallbacks, Router, type Middleware, type MiddlewareConfigurator, type Next, type HttpRequest } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { Application } from '@orieljs/foundation'
import {
  applyMiddlewareCallbacks,
  ConvertEmptyStringsToNull,
  HandleCors,
  HttpException,
  HttpServiceProvider,
  PreventRequestsDuringMaintenance,
  setClientAddress,
  TrimStrings,
  TrustHosts,
  type Kernel,
} from '@orieljs/http'
import { PipelineServiceProvider } from '@orieljs/pipeline'
import { BaseRouter } from '@orieljs/routing'
import { afterEach, describe, expect, test } from 'vitest'
import { recordingHandler } from '../Routing/support'

afterEach(() => Container.setInstance(undefined))

class Outermost implements Middleware {
  async handle(request: HttpRequest, next: Next) {
    return next(request)
  }
}

async function setup(configure?: (m: MiddlewareConfigurator) => unknown, env = 'production') {
  const app = new Application('/tmp/oriel-trust-hosts')
  app.instance(ConfigRepository, new Repository({ app: { env, url: 'https://example.com' }, http: { trusted_proxies: ['10.0.0.1'] } }))
  await app.register(PipelineServiceProvider)
  const router = new BaseRouter(app)
  app.instance(Router, router)
  await app.register(HttpServiceProvider)
  const handler = recordingHandler()
  app.instance(ExceptionHandler, handler)
  router.get('/', () => 'home')
  const kernel = app.make(HttpKernel) as Kernel
  kernel.prependMiddleware(Outermost)
  if (configure !== undefined) {
    app.instance(MiddlewareCallbacks, [(m: unknown) => void configure(m as MiddlewareConfigurator)])
    applyMiddlewareCallbacks(app, kernel)
  }
  return { app, kernel, handler }
}

const at = (url: string, headers: Record<string, string> = {}, from?: string) => {
  const request = new Request(url, { headers })
  setClientAddress(request, from)
  return request
}
const status = async (app: Application, request: Request) => (await app.handle(request)).status

describe('TrustHosts', () => {
  test('without trustHosts() any Host is answered', async () => {
    const { app, kernel } = await setup()
    expect(kernel.getGlobalMiddleware()).not.toContain(TrustHosts)
    expect(await status(app, at('http://anything.test/'))).toBe(200)
  })

  test('trustHosts() goes before the framework middleware, after what was prepended', async () => {
    const { kernel } = await setup((m) => m.trustHosts())
    expect(kernel.getGlobalMiddleware()).toEqual([Outermost, TrustHosts, HandleCors, PreventRequestsDuringMaintenance, TrimStrings, ConvertEmptyStringsToNull])
  })

  test('with it, APP_URL\'s host and a subdomain pass, and another host answers 404 "Bad hostname provided."', async () => {
    const { app } = await setup((m) => m.trustHosts())
    expect(await status(app, at('https://example.com/'))).toBe(200)
    expect(await status(app, at('https://EXAMPLE.com/'))).toBe(200)
    expect(await status(app, at('https://api.eu.example.com/'))).toBe(200)
    const other = await app.handle(at('https://example.com.evil.test/'))
    expect([other.status, await other.json()]).toEqual([404, { message: 'Bad hostname provided.' }])
    expect(await status(app, at('https://notexample.com/'))).toBe(404)
  })

  test('at lists hosts and patterns; subdomains: false leaves APP_URL\'s out; at may be a function', async () => {
    const listed = await setup((m) => m.trustHosts({ at: ['shop.test', /^preview-\d+\.example\.net$/] }))
    for (const host of ['shop.test', 'preview-7.example.net', 'example.com', 'www.example.com']) {
      expect([host, await status(listed.app, at(`https://${host}/`))]).toEqual([host, 200])
    }
    expect(await status(listed.app, at('https://www.shop.test/'))).toBe(404)
    const only = await setup((m) => m.trustHosts({ at: ['shop.test'], subdomains: false }))
    expect(await status(only.app, at('https://shop.test/'))).toBe(200)
    expect(await status(only.app, at('https://example.com/'))).toBe(404)
    const lazy = await setup((m) => m.trustHosts({ at: () => ['late.test'], subdomains: false }))
    expect(await status(lazy.app, at('https://late.test/'))).toBe(200)
    expect(await status(lazy.app, at('https://example.com/'))).toBe(404)
  })

  test('the forwarded host from a trusted proxy is the one checked', async () => {
    const { app } = await setup((m) => m.trustHosts())
    expect(await status(app, at('http://10.0.0.5:3000/', { 'x-forwarded-host': 'example.com' }, '10.0.0.1'))).toBe(200)
    expect(await status(app, at('http://example.com/', { 'x-forwarded-host': 'evil.test' }, '10.0.0.1'))).toBe(404)
    expect(await status(app, at('http://example.com/', { 'x-forwarded-host': 'evil.test' }, '203.0.113.9'))).toBe(200)
  })

  test('in local and in testing it checks nothing', async () => {
    for (const env of ['local', 'testing']) {
      const { app } = await setup((m) => m.trustHosts(), env)
      expect([env, await status(app, at('https://evil.test/'))]).toEqual([env, 200])
    }
  })

  test('the 404 goes through the handler, so an app\'s errors/404.tsx shows', async () => {
    const { app, handler } = await setup((m) => m.trustHosts())
    await app.handle(at('https://evil.test/'))
    expect(handler.reported[0]).toBeInstanceOf(HttpException)
    expect((handler.reported[0] as HttpException).status).toBe(404)
  })
})
