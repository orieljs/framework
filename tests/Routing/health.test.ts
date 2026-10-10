import { ConfigRepository, EventDispatcher, ExceptionHandler, Router, RoutingPaths } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { Dispatcher } from '@orieljs/events'
import { Application } from '@orieljs/foundation'
import { PipelineServiceProvider } from '@orieljs/pipeline'
import { type BaseRouter, DiagnosingHealth, healthResponse, RoutingServiceProvider } from '@orieljs/routing'
import { afterEach, describe, expect, test } from 'vitest'
import { recordingHandler, send } from './support'

afterEach(() => Container.setInstance(undefined))

interface HealthApp {
  app: Application
  router: BaseRouter
  events: Dispatcher
  handler: ReturnType<typeof recordingHandler>
}

/** An app with the health route on /up, a real event dispatcher and a recording exception handler. */
async function healthApp(config: Record<string, unknown> = {}): Promise<HealthApp> {
  const app = new Application('/tmp/oriel-health')
  app.instance(ConfigRepository, new Repository({ app: { name: 'Oriel', debug: false, ...config } }))
  app.instance(RoutingPaths, { health: '/up', apiPrefix: 'api' })
  const events = new Dispatcher(app)
  app.instance(EventDispatcher, events)
  const handler = recordingHandler()
  app.instance(ExceptionHandler, handler)
  await app.register(PipelineServiceProvider)
  await app.register(RoutingServiceProvider)
  await app.boot()
  return { app, router: app.make(Router) as BaseRouter, events, handler }
}

describe('/up', () => {
  test('answers 200 with the "Application up" page and the response time', async () => {
    const { app, router } = await healthApp()
    const response = await send(app, router, 'GET', '/up')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8')
    const html = await response.text()
    expect(html).toContain('<title>Oriel</title>')
    expect(html).toContain('<h1>Application up</h1>')
    expect(html).toMatch(/HTTP request received\. Response rendered in <span class="time">\d+ ms<\/span>\./)
    expect(html).not.toContain('experiencing problems')
  })

  test('dispatches DiagnosingHealth once per request, so listeners can add checks', async () => {
    const { app, router, events } = await healthApp()
    const seen: unknown[] = []
    events.listen(DiagnosingHealth, (event) => void seen.push(event))
    await send(app, router, 'GET', '/up')
    await send(app, router, 'GET', '/up')
    expect(seen).toHaveLength(2)
    expect(seen[0]).toBeInstanceOf(DiagnosingHealth)
    expect(seen[1]).not.toBe(seen[0])
  })

  test('a listener that throws: 500 "Application experiencing problems", the exception reported, its message not shown', async () => {
    const { app, router, events, handler } = await healthApp()
    const failure = new Error('SQLSTATE[HY000] [2002] Connection refused (secret-host:5432)')
    events.listen(DiagnosingHealth, async () => {
      throw failure
    })
    const response = await send(app, router, 'GET', '/up')
    expect(response.status).toBe(500)
    const html = await response.text()
    expect(html).toContain('<h1>Application experiencing problems</h1>')
    expect(html).toMatch(/Response rendered in <span class="time">\d+ ms<\/span>\./)
    expect(html).not.toContain('secret-host')
    expect(html).not.toContain('Application up')
    expect(handler.reported).toEqual([failure])
  })

  test('with app.debug the exception is rethrown, so the error page shows it (reported once)', async () => {
    const { app, router, events, handler } = await healthApp({ debug: true })
    const failure = new Error('The cache is unreachable')
    events.listen(DiagnosingHealth, () => {
      throw failure
    })
    const response = await send(app, router, 'GET', '/up')
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ message: 'The cache is unreachable' })
    expect(handler.reported).toEqual([failure])
  })

  test('answers 200 when no event dispatcher is bound', async () => {
    const app = new Application('/tmp/oriel-health')
    app.instance(RoutingPaths, { health: '/up', apiPrefix: 'api' })
    await app.register(PipelineServiceProvider)
    await app.register(RoutingServiceProvider)
    await app.boot()
    const response = await send(app, app.make(Router) as BaseRouter, 'GET', '/up')
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('<title>Oriel</title>')
  })
})

describe('healthResponse()', () => {
  test('the page is self-contained, dark and flat: inline CSS on the style tokens, no script, link or web font', async () => {
    const html = await healthResponse().text()
    expect(html).toContain('<style>')
    for (const token of ['#1a1a1a', '#212121', '#74ec5a', '#ba94ff', 'system-ui']) expect(html).toContain(token)
    expect(html).not.toMatch(/<script|<link|@import|url\(|box-shadow|gradient/)
  })

  test('a failed check turns the page red and the status 500', async () => {
    const response = healthResponse({ healthy: false, milliseconds: 12 })
    expect(response.status).toBe(500)
    const html = await response.text()
    expect(html).toContain('class="dot down"')
    expect(html).toContain('Response rendered in <span class="time">12 ms</span>.')
  })

  test('the app name is escaped, and the time is left out when unknown', async () => {
    const html = await healthResponse({ appName: '<b>Blog</b> & "co"' }).text()
    expect(html).toContain('<title>&#60;b&#62;Blog&#60;/b&#62; &#38; &#34;co&#34;</title>')
    expect(html).toContain('HTTP request received.</p>')
    expect(html).not.toContain('Response rendered')
  })
})
