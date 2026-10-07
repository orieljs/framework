import { ConfigRepository, ExceptionHandler, HttpKernel, HttpRequest, Router } from '@orieljs/contracts'
import { Container, inject } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { Application } from '@orieljs/foundation'
import { ErrorHandler, exceedsJsonDepth, IncomingRequest, Kernel } from '@orieljs/http'
import { PipelineServiceProvider } from '@orieljs/pipeline'
import { BaseRouter } from '@orieljs/routing'
import { afterEach, describe, expect, test } from 'vitest'

afterEach(() => Container.setInstance(undefined))

const nested = (depth: number) => '{"a":'.repeat(depth) + '1' + '}'.repeat(depth)

async function setup(http: Record<string, unknown> = {}) {
  const app = new Application('/tmp/oriel-json-depth')
  app.instance(ConfigRepository, new Repository({ http }))
  await app.register(PipelineServiceProvider)
  const router = new BaseRouter(app)
  app.instance(Router, router)
  app.instance(HttpKernel, new Kernel(app))
  app.instance(ExceptionHandler, new ErrorHandler(app))
  router.post('/echo', () => inject(HttpRequest).content().length)
  const post = (body: string, accept = 'application/json') =>
    app.handle(new Request('http://localhost/echo', { method: 'POST', body, headers: { 'content-type': 'application/json', accept } }))
  return { post }
}

describe('exceedsJsonDepth()', () => {
  test('counts nested objects and arrays, not brackets inside strings', () => {
    expect(exceedsJsonDepth(nested(3), 3)).toBe(false)
    expect(exceedsJsonDepth(nested(4), 3)).toBe(true)
    expect(exceedsJsonDepth('[[[]]]', 2)).toBe(true)
    expect(exceedsJsonDepth(`{"a":"${'['.repeat(50)}","b":"\\"{{{"}`, 1)).toBe(false)
    expect(exceedsJsonDepth('1', 0)).toBe(false)
  })
})

describe('the kernel', () => {
  test('answers 400 when a JSON body is nested deeper than http.max_json_depth (default 512)', async () => {
    const { post } = await setup()
    const ok = await post(nested(512))
    expect([ok.status, await ok.text()]).toEqual([200, String(nested(512).length)])
    const deep = await post(nested(513))
    expect([deep.status, await deep.json()]).toEqual([400, { message: 'The request body is nested too deeply.' }])
  })

  test('a body deep enough to overflow the stack is a 400, never a 500', async () => {
    const { post } = await setup()
    expect((await post(nested(100_000))).status).toBe(400)
    expect((await post(nested(100_000), 'text/html')).status).toBe(400)
  })

  test('the limit is configurable, and null lifts it', async () => {
    expect((await (await setup({ max_json_depth: 2 })).post(nested(3))).status).toBe(400)
    expect((await (await setup({ max_json_depth: null })).post(nested(600))).status).toBe(200)
  })

  test('content() is the raw body (HttpRequest contract)', async () => {
    const request: HttpRequest = new IncomingRequest(
      new Request('http://localhost/', { method: 'POST', body: '{"name":"  Ann  "}', headers: { 'content-type': 'application/json' } }),
    )
    await request.load()
    expect([request.content(), request.input('name')]).toEqual(['{"name":"  Ann  "}', '  Ann  '])
  })
})
