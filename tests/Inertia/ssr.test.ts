import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ConfigRepository, EventDispatcher, type Application, type InertiaPage } from '@orieljs/contracts'
import { HttpGateway, SSR_RENDER_FAILED } from '@orieljs/inertia'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { InertiaTest } from './support/InertiaTest'

/** A stand-in SSR server: answers /render (or /__inertia_ssr) with `reply`, and records what it received. */
async function ssrServer(reply: (path: string, body: unknown) => { status: number; json: unknown }) {
  const received: Array<{ path: string; body: unknown }> = []
  const server: Server = createServer((request: IncomingMessage, response) => {
    let text = ''
    request.on('data', (chunk: Buffer) => (text += chunk.toString()))
    request.on('end', () => {
      const body = text === '' ? undefined : (JSON.parse(text) as unknown)
      received.push({ path: request.url ?? '', body })
      const { status, json } = reply(request.url ?? '', body)
      response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(json))
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return { url, received, close: () => new Promise<void>((resolve) => server.close(() => resolve())) }
}

describe('server-side rendering through the gateway', () => {
  const t = InertiaTest.boot()
  let server: Awaited<ReturnType<typeof ssrServer>> | undefined

  afterEach(async () => {
    await server?.close()
    server = undefined
  })

  function useSsr(url: string): void {
    const config = t.app.make(ConfigRepository)
    config.set('inertia.ssr.url', url)
    config.set('inertia.ssr.ensure_bundle_exists', false)
  }

  test('splices the rendered head and body into the root view', async () => {
    server = await ssrServer(() => ({ status: 200, json: { head: ['<title inertia>SSR</title>', '<meta name="x">'], body: '<div id="app" data-server-rendered="true">Hi</div>' } }))
    useSsr(server.url)
    const response = await t.get('/')
    response.assertOk()
    expect(response.content).toContain('<title inertia>SSR</title>\n<meta name="x">')
    expect(response.content).toContain('<div id="app" data-server-rendered="true">Hi</div>')
    expect(server.received).toHaveLength(1)
    expect(server.received[0]!.path).toBe('/render')
    expect((server.received[0]!.body as InertiaPage).component).toBe('Home')
  })

  test('falls back to client-side rendering and dispatches an event when the render fails', async () => {
    server = await ssrServer(() => ({ status: 500, json: { error: 'window is not defined', type: 'browser-api', browserApi: 'window' } }))
    useSsr(server.url)
    const failures: unknown[] = []
    t.app.make(EventDispatcher).listen(SSR_RENDER_FAILED, (failure: unknown) => void failures.push(failure))
    const response = await t.get('/')
    response.assertOk()
    expect(response.content).toContain('<script data-page="app" type="application/json">')
    expect(failures).toMatchObject([{ error: 'window is not defined', type: 'browser-api', browserApi: 'window' }])
  })

  test('throws when inertia.ssr.throw_on_error is on', async () => {
    server = await ssrServer(() => ({ status: 500, json: { error: 'boom', type: 'render' } }))
    useSsr(server.url)
    t.app.make(ConfigRepository).set('inertia.ssr.throw_on_error', true)
    ;(await t.get('/')).assertServerError()
  })

  test('an unreachable server is a connection failure, not an error page', async () => {
    useSsr('http://127.0.0.1:1')
    ;(await t.get('/')).assertOk().assertSee('<script data-page="app"', false)
  })

  test('is skipped when no SSR bundle exists', async () => {
    server = await ssrServer(() => ({ status: 200, json: { head: [], body: 'SSR' } }))
    t.app.make(ConfigRepository).set('inertia.ssr.url', server.url)
    ;(await t.get('/')).assertOk()
    expect(server.received).toHaveLength(0)
  })

  test('is skipped for Inertia (JSON) visits', async () => {
    server = await ssrServer(() => ({ status: 200, json: { head: [], body: 'SSR' } }))
    useSsr(server.url)
    await t.withHeaders({ 'X-Inertia': 'true' }).get('/')
    expect(server.received).toHaveLength(0)
  })
})

describe('HttpGateway', () => {
  let base: string

  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), 'oriel-ssr-'))
  })

  afterEach(() => rmSync(base, { recursive: true, force: true }))

  /** Just enough of an Application for the gateway: paths and a config repository. */
  function appWith(config: Record<string, unknown>): Application {
    const repository = { get: (key: string, fallback: unknown) => (key in config ? config[key] : fallback) }
    return {
      basePath: (path = '') => join(base, path),
      publicPath: (path = '') => join(base, 'public', path),
      bound: (token: unknown) => token === ConfigRepository,
      make: () => repository,
    } as unknown as Application
  }

  const page: InertiaPage = { component: 'Home', props: {}, url: '/', version: '' }

  test('posts to the Vite dev server while public/hot exists', async () => {
    const server = await ssrServer(() => ({ status: 200, json: { head: ['<link rel="stylesheet">'], body: 'hot body' } }))
    try {
      mkdirSync(join(base, 'public'), { recursive: true })
      writeFileSync(join(base, 'public', 'hot'), `${server.url}/\n`)
      const gateway = new HttpGateway(appWith({}))
      expect(await gateway.dispatch(page)).toEqual({ head: '<link rel="stylesheet">', body: 'hot body' })
      expect(server.received[0]!.path).toBe('/__inertia_ssr')
    } finally {
      await server.close()
    }
  })

  test('finds the bundle in bootstrap/ssr', async () => {
    const gateway = new HttpGateway(appWith({}))
    expect(gateway.bundle()).toBeUndefined()
    mkdirSync(join(base, 'bootstrap', 'ssr'), { recursive: true })
    writeFileSync(join(base, 'bootstrap', 'ssr', 'ssr.js'), '')
    expect(gateway.bundle()).toBe(join(base, 'bootstrap', 'ssr', 'ssr.js'))
  })

  test('disable() and inertia.ssr.enabled turn SSR off', async () => {
    const gateway = new HttpGateway(appWith({ 'inertia.ssr.ensure_bundle_exists': false, 'inertia.ssr.url': 'http://127.0.0.1:1' }))
    gateway.disable()
    expect(gateway.enabled(undefined)).toBe(false)
    expect(new HttpGateway(appWith({ 'inertia.ssr.enabled': false })).enabled(undefined)).toBe(false)
  })

  test('isHealthy() checks GET /health', async () => {
    const server = await ssrServer(() => ({ status: 200, json: { status: 'OK' } }))
    try {
      expect(await new HttpGateway(appWith({ 'inertia.ssr.url': server.url })).isHealthy()).toBe(true)
      expect(server.received[0]!.path).toBe('/health')
      expect(await new HttpGateway(appWith({ 'inertia.ssr.url': 'http://127.0.0.1:1' })).isHealthy()).toBe(false)
    } finally {
      await server.close()
    }
  })
})
