import { setTimeout as sleep } from 'node:timers/promises'
import { ConfigRepository, ExceptionHandler, HttpKernel, HttpRequest, Router } from '@orieljs/contracts'
import { Container, inject } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { Application } from '@orieljs/foundation'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { detectRuntime, ErrorHandler, Kernel, serve, toWebRequest, type Runtime, type RunningServer } from '@orieljs/http'
import { PipelineServiceProvider } from '@orieljs/pipeline'
import { BaseRouter } from '@orieljs/routing'
import { afterEach, describe, expect, test, vi } from 'vitest'

const servers: RunningServer[] = []
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()))
  Container.setInstance(undefined)
  vi.restoreAllMocks()
})

async function makeApp(config: Record<string, unknown> = {}) {
  const app = new Application('/tmp/oriel-serve')
  app.instance(ConfigRepository, new Repository(config))
  await app.register(PipelineServiceProvider)
  const router = new BaseRouter(app)
  app.instance(Router, router)
  app.instance(HttpKernel, new Kernel(app))
  app.instance(ExceptionHandler, new ErrorHandler(app))
  const terminated: string[] = []
  app.terminating(() => void terminated.push('done'))
  router.get('/', () => 'hello')
  router.post('/echo', () => inject(HttpRequest).all())
  router.get('/ip', () => inject(HttpRequest).ip() ?? 'none')
  router.get('/cookies', () => {
    const headers = new Headers()
    headers.append('set-cookie', 'a=1; Path=/')
    headers.append('set-cookie', 'b=2; Path=/')
    return new Response('ok', { headers })
  })
  router.get('/stream', () => {
    const encoder = new TextEncoder()
    return new Response(
      new ReadableStream<Uint8Array>({
        async start(controller) {
          controller.enqueue(encoder.encode('first,'))
          await sleep(10)
          controller.enqueue(encoder.encode('second'))
          controller.close()
        },
      }),
    )
  })
  router.get('/slow', async () => {
    await sleep(150)
    return 'finally'
  })
  return { app, terminated }
}

async function start(runtime: Runtime, config: Record<string, unknown> = {}) {
  const { app, terminated } = await makeApp(config)
  const server = await serve(app, { port: 0, signals: false, runtime, onListen: () => undefined, shutdownTimeout: 2000 })
  servers.push(server)
  return { server, terminated }
}

/** Each runtime tests its own adapter: the Node suite runs node:http, the Bun suite runs Bun.serve. */
const runtimes: Runtime[] = [detectRuntime()]

test('detectRuntime() matches the process', () => {
  expect(detectRuntime()).toBe((process.versions as { bun?: string }).bun !== undefined ? 'bun' : 'node')
})

describe.each(runtimes)('the %s adapter', (runtime) => {
  test('serves requests through the kernel', async () => {
    const { server } = await start(runtime)
    expect(server.runtime).toBe(runtime)
    expect(server.url).toBe(`http://127.0.0.1:${server.port}`)
    const response = await fetch(`${server.url}/`)
    expect([response.status, response.headers.get('content-type'), await response.text()]).toEqual([
      200, 'text/html; charset=utf-8', 'hello',
    ])
    expect((await fetch(`${server.url}/missing`)).status).toBe(404)
  })

  test('streams request bodies in and response bodies out', async () => {
    const { server } = await start(runtime)
    const echo = await fetch(`${server.url}/echo`, {
      method: 'POST',
      body: JSON.stringify({ name: ' Ann ' }),
      headers: { 'content-type': 'application/json' },
    })
    expect(await echo.json()).toEqual({ name: 'Ann' })
    expect(await (await fetch(`${server.url}/stream`)).text()).toBe('first,second')
  })

  test('keeps several Set-Cookie headers, strips HEAD bodies and knows the client address', async () => {
    const { server } = await start(runtime)
    expect((await fetch(`${server.url}/cookies`)).headers.getSetCookie()).toEqual(['a=1; Path=/', 'b=2; Path=/'])
    const head = await fetch(`${server.url}/`, { method: 'HEAD' })
    expect([head.status, await head.text()]).toEqual([200, ''])
    expect(await (await fetch(`${server.url}/ip`)).text()).toBe('127.0.0.1')
  })

  test('answers 413 for an oversized body and keeps serving (declared length and chunked)', async () => {
    const { server } = await start(runtime, { http: { max_body_size: 1024 } })
    const json = { 'content-type': 'application/json' }
    const declared = await fetch(`${server.url}/echo`, { method: 'POST', body: new Uint8Array(2048), headers: json })
    expect(declared.status).toBe(413)
    await declared.text()
    expect((await fetch(`${server.url}/`)).status).toBe(200)

    let sent = 0
    const chunked = await fetch(`${server.url}/echo`, {
      method: 'POST',
      duplex: 'half',
      headers: json,
      body: new ReadableStream<Uint8Array>({
        pull(controller) {
          if (sent++ < 8) controller.enqueue(new Uint8Array(512))
          else controller.close()
        },
      }),
    } as RequestInit)
    expect(chunked.status).toBe(413)
    await chunked.text()
    expect((await fetch(`${server.url}/`)).status).toBe(200)
    expect((await fetch(`${server.url}/echo`, { method: 'POST', body: '{}', headers: json })).status).toBe(200)
  })

  test('terminates each request after the response is sent', async () => {
    const { server, terminated } = await start(runtime)
    await (await fetch(`${server.url}/`)).text()
    await vi.waitFor(() => expect(terminated).toEqual(['done']))
  })

  test('close() waits for in-flight requests, then stops accepting connections', async () => {
    const { server } = await start(runtime)
    const inFlight = fetch(`${server.url}/slow`).then((response) => response.text())
    await sleep(30)
    await server.close()
    expect(await inFlight).toBe('finally')
    await server.closed
    await expect(fetch(`${server.url}/`)).rejects.toThrow()
  })
})

test('toWebRequest keeps protocol-relative request targets on the request host', () => {
  const convert = (url: string) => {
    const req = { url, method: 'GET', headers: { host: 'app.test' }, rawHeaders: ['Host', 'app.test'] }
    const res = { once: () => undefined, writableFinished: false }
    return new URL(toWebRequest(req as unknown as IncomingMessage, res as unknown as ServerResponse, 'localhost:3000').url)
  }
  const evil = convert('//evil.com/admin?x=1')
  expect([evil.host, evil.pathname, evil.search]).toEqual(['app.test', '//evil.com/admin', '?x=1'])
  expect(convert('/plain').href).toBe('http://app.test/plain')
  expect(convert('http://evil.com/x').host).toBe('app.test')
})

test('serve() boots the application and announces the URL', async () => {
  const { app } = await makeApp()
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
  const server = await serve(app, { port: 0, signals: false })
  servers.push(server)
  expect(app.isBooted()).toBe(true)
  expect(log).toHaveBeenCalledWith(`Server running on [${server.url}].`)
})
