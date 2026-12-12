import type { HttpResponse } from '@orieljs/contracts'
import { createHash } from 'node:crypto'
import { HttpRequest } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { SetCacheHeaders, type BaseRouter } from '@orieljs/routing'
import { afterEach, describe, expect, test } from 'vitest'
import { fakeRequest, makeRouterApp } from './support'

afterEach(() => {
  Container.setInstance(undefined)
})

async function cachedApp() {
  const { app, router } = await makeRouterApp()
  router.aliasMiddleware('cache.headers', SetCacheHeaders)
  router.get('/docs', () => 'the docs').middleware('cache.headers:public;max_age=3600;s_maxage=86400;stale_while_revalidate=60;etag')
  router.post('/form', () => 'posted').middleware('cache.headers:public;max_age=3600')
  router.get('/private', () => 'mine').middleware('cache.headers:private;max_age=60')
  router.get('/no-store', () => new Response('fresh', { headers: { 'cache-control': 'no-store' } })).middleware('cache.headers:public;max_age=3600')
  router.get('/cookie', () => new Response('session', { headers: { 'set-cookie': 'oriel_session=abc; Path=/' } })).middleware('cache.headers:public;max_age=3600')
  return { app, router }
}

function send(app: Container, router: BaseRouter, method: string, path: string, headers: Record<string, string> = {}): Promise<HttpResponse | Response> {
  const scope = app.createScope()
  const request = fakeRequest(method, `http://localhost${path}`, headers)
  scope.instance(HttpRequest, request)
  return scope.run(() => router.dispatch(request))
}

const etag = `"${createHash('md5').update('the docs').digest('hex')}"`

describe('cache.headers', () => {
  test("writes Laravel's directives into Cache-Control, with dashes", async () => {
    const { app, router } = await cachedApp()
    const response = await send(app, router, 'GET', '/docs')
    expect(response.headers.get('cache-control')).toBe('public, max-age=3600, s-maxage=86400, stale-while-revalidate=60')
    expect(await send(app, router, 'GET', '/private').then((r) => r.headers.get('cache-control'))).toBe('private, max-age=60')
  })

  test('etag sets an ETag from the body, and a matching If-None-Match gets 304 with no body', async () => {
    const { app, router } = await cachedApp()
    expect((await send(app, router, 'GET', '/docs')).headers.get('etag')).toBe(etag)
    const again = await send(app, router, 'GET', '/docs', { 'if-none-match': etag })
    expect(again.status).toBe(304)
    expect(await again.text()).toBe('')
    expect(again.headers.get('etag')).toBe(etag)
    expect((await send(app, router, 'GET', '/docs', { 'if-none-match': `W/${etag}` })).status).toBe(304)
    expect((await send(app, router, 'GET', '/docs', { 'if-none-match': '"other"' })).status).toBe(200)
  })

  test('only GET and HEAD get headers', async () => {
    const { app, router } = await cachedApp()
    expect((await send(app, router, 'POST', '/form')).headers.get('cache-control')).toBeNull()
    expect((await send(app, router, 'HEAD', '/docs')).headers.get('cache-control')).toContain('public')
  })

  test('a response that says no-store, or sets a cookie, is left alone', async () => {
    const { app, router } = await cachedApp()
    expect((await send(app, router, 'GET', '/no-store')).headers.get('cache-control')).toBe('no-store')
    expect((await send(app, router, 'GET', '/cookie')).headers.get('cache-control')).toBeNull()
  })
})
