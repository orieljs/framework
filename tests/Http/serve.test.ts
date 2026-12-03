import { connect, type AddressInfo } from 'node:net'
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
import { nodeTimeouts } from '../../src/Oriel/Http/server/node'

const servers: RunningServer[] = []
/** What the streaming routes saw: bytes pulled from a large body, and whether a body was cancelled. */
const probe = { pulled: 0, cancelled: false }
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
  router.get('/two-chunks', () => {
    const encoder = new TextEncoder()
    return new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode('<p>renamed '))
          controller.enqueue(encoder.encode('page</p>'))
          controller.close()
        },
      }),
      { headers: { 'content-type': 'text/html' } },
    )
  })
  router.get('/gap', () => {
    const encoder = new TextEncoder()
    return new Response(
      new ReadableStream<Uint8Array>({
        async start(controller) {
          controller.enqueue(encoder.encode('first,'))
          await sleep(300)
          controller.enqueue(encoder.encode('second'))
          controller.close()
        },
      }),
    )
  })
  router.get('/large', () => {
    const chunk = new Uint8Array(64 * 1024)
    return new Response(
      new ReadableStream<Uint8Array>({
        pull(controller) {
          if (probe.pulled >= 32 * 1024 * 1024) return controller.close()
          probe.pulled += chunk.byteLength
          controller.enqueue(chunk)
        },
        cancel() {
          probe.cancelled = true
        },
      }),
    )
  })
  router.get('/endless', () => {
    const chunk = new TextEncoder().encode('tick\n')
    return new Response(
      new ReadableStream<Uint8Array>({
        async pull(controller) {
          await sleep(5)
          controller.enqueue(chunk)
        },
        cancel() {
          probe.cancelled = true
        },
      }),
    )
  })
  router.get('/late-stream', async () => {
    // Answers after the client below has gone: a stream whose first write meets a closed connection.
    await sleep(300)
    const chunk = new TextEncoder().encode('tick\n')
    return new Response(
      new ReadableStream<Uint8Array>({
        async pull(controller) {
          await sleep(5)
          controller.enqueue(chunk)
        },
        cancel() {
          probe.cancelled = true
        },
      }),
    )
  })
  router.get('/broken', () => {
    const encoder = new TextEncoder()
    return new Response(
      new ReadableStream<Uint8Array>({
        async start(controller) {
          controller.enqueue(encoder.encode('part of it,'))
          await sleep(20)
          controller.error(new Error('The body failed.'))
        },
      }),
    )
  })
  router.get('/no-content', () => new Response(null, { status: 204, headers: { 'x-kind': 'none' } }))
  router.get('/not-modified', () => new Response(null, { status: 304, headers: { etag: '"v1"' } }))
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

describe('the host and the timeouts', () => {
  afterEach(() => vi.unstubAllEnvs())
  const quiet = { port: 0, signals: false, onListen: () => undefined } as const

  test('serve() listens on HOST when no hostname is given, then SERVER_HOST', async () => {
    vi.stubEnv('HOST', '0.0.0.0')
    const first = await serve((await makeApp()).app, quiet)
    servers.push(first)
    expect(first.hostname).toBe('0.0.0.0')
    vi.stubEnv('HOST', '')
    vi.stubEnv('SERVER_HOST', '0.0.0.0')
    const second = await serve((await makeApp()).app, quiet)
    servers.push(second)
    expect(second.hostname).toBe('0.0.0.0')
  })

  test('an explicit hostname wins over HOST', async () => {
    vi.stubEnv('HOST', '0.0.0.0')
    const server = await serve((await makeApp()).app, { ...quiet, hostname: '127.0.0.1' })
    servers.push(server)
    expect(server.hostname).toBe('127.0.0.1')
  })

  test('nodeTimeouts() is 65 s, 66 s and 300 s by default and follows the options', () => {
    const base = { port: 0, hostname: '127.0.0.1', signals: false, shutdownTimeout: 10, workers: 1 }
    expect(nodeTimeouts({ ...base, keepAliveTimeout: 65, requestTimeout: 300 })).toEqual({ keepAliveTimeout: 65_000, headersTimeout: 66_000, requestTimeout: 300_000 })
    expect(nodeTimeouts({ ...base, keepAliveTimeout: 5, requestTimeout: 30 })).toEqual({ keepAliveTimeout: 5_000, headersTimeout: 6_000, requestTimeout: 30_000 })
    expect(nodeTimeouts({ ...base, keepAliveTimeout: 120, requestTimeout: 60 })).toEqual({ keepAliveTimeout: 120_000, headersTimeout: 60_000, requestTimeout: 60_000 })
    expect(nodeTimeouts({ ...base, keepAliveTimeout: 65, requestTimeout: 0 })).toEqual({ keepAliveTimeout: 65_000, headersTimeout: 66_000, requestTimeout: 0 })
  })

  test.skipIf((process.versions as { bun?: string }).bun !== undefined)('a one-second keep-alive closes an idle connection', async () => {
    const server = await serve((await makeApp()).app, { ...quiet, runtime: 'node', keepAliveTimeout: 1 })
    servers.push(server)
    const socket = connect(server.port, '127.0.0.1')
    let received = ''
    socket.on('data', (chunk) => void (received += chunk.toString()))
    await new Promise<void>((resolve) => socket.once('connect', () => resolve()))
    socket.write('GET / HTTP/1.1\r\nHost: localhost\r\nConnection: keep-alive\r\n\r\n')
    const started = Date.now()
    await new Promise<void>((resolve) => socket.once('close', () => resolve()))
    const idle = Date.now() - started
    expect(received).toContain('HTTP/1.1 200')
    expect(idle).toBeGreaterThan(700)
    expect(idle).toBeLessThan(4000)
    void (socket.address() as AddressInfo)
  })
})

/** A raw HTTP/1.1 exchange on its own connection, closed after the answer: the bytes the server sent. */
function rawExchange(port: number, request: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1', () => socket.write(request))
    const chunks: Buffer[] = []
    socket.on('data', (chunk: Buffer) => chunks.push(chunk))
    socket.on('end', () => resolve(Buffer.concat(chunks).toString('latin1')))
    socket.on('error', reject)
  })
}

/** The status line and headers (names lower-cased) of a raw answer, and its body bytes as sent. */
async function rawGet(port: number, path: string, method = 'GET') {
  const text = await rawExchange(port, `${method} ${path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`)
  const end = text.indexOf('\r\n\r\n')
  const [status, ...lines] = text.slice(0, end).split('\r\n')
  const headers = Object.fromEntries(lines.map((line) => [line.slice(0, line.indexOf(':')).toLowerCase(), line.slice(line.indexOf(':') + 1).trim()]))
  return { status: status!, headers, body: text.slice(end + 4) }
}

describe.skipIf(detectRuntime() !== 'node')('writing the response (node:http)', () => {
  afterEach(() => {
    probe.pulled = 0
    probe.cancelled = false
  })

  test('a body complete at once has a Content-Length and no chunked encoding', async () => {
    const { server } = await start('node')
    const answer = await rawGet(server.port, '/')
    expect([answer.headers['content-length'], answer.headers['transfer-encoding'], answer.body]).toEqual(['5', undefined, 'hello'])
  })

  test('two chunks ready at once, as a renamed page sends them, go out the same way', async () => {
    const { server } = await start('node')
    const answer = await rawGet(server.port, '/two-chunks')
    expect([answer.headers['content-length'], answer.headers['transfer-encoding'], answer.body]).toEqual(['19', undefined, '<p>renamed page</p>'])
  })

  test("a stream's first chunk arrives before the stream ends", async () => {
    const { server } = await start('node')
    const started = Date.now()
    const reader = (await fetch(`${server.url}/gap`)).body!.getReader()
    const first = await reader.read()
    const firstAt = Date.now() - started
    let rest = ''
    for (let read = await reader.read(); !read.done; read = await reader.read()) rest += new TextDecoder().decode(read.value)
    expect([new TextDecoder().decode(first.value), rest]).toEqual(['first,', 'second'])
    expect(firstAt).toBeLessThan(200)
    expect(Date.now() - started).toBeGreaterThanOrEqual(290)
  })

  test('a slow reader holds a large stream back', async () => {
    const { server } = await start('node')
    const socket = connect(server.port, '127.0.0.1', () => socket.write('GET /large HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n'))
    socket.pause()
    await sleep(300)
    expect(probe.pulled).toBeGreaterThan(0)
    expect(probe.pulled).toBeLessThan(8 * 1024 * 1024)
    socket.destroy()
  })

  test("a client that goes away mid-stream cancels the app's stream, and the server answers the next request", async () => {
    const { server } = await start('node')
    await new Promise<void>((resolve, reject) => {
      const socket = connect(server.port, '127.0.0.1', () => socket.write('GET /endless HTTP/1.1\r\nHost: localhost\r\n\r\n'))
      socket.once('data', () => {
        socket.destroy()
        resolve()
      })
      socket.on('error', reject)
    })
    await vi.waitFor(() => expect(probe.cancelled).toBe(true), { timeout: 2000 })
    expect(await (await fetch(`${server.url}/`)).text()).toBe('hello')
  })

  test("a client that goes away before the stream starts cancels it, and the request is terminated", async () => {
    const { server, terminated } = await start('node')
    const socket = connect(server.port, '127.0.0.1', () => socket.write('GET /late-stream HTTP/1.1\r\nHost: localhost\r\n\r\n'))
    socket.on('error', () => undefined)
    await sleep(100)
    socket.destroy()
    await vi.waitFor(() => expect([probe.cancelled, terminated]).toEqual([true, ['done']]), { timeout: 2000 })
  })

  test('a stream that fails mid-body cuts the connection', async () => {
    const { server } = await start('node')
    const response = await fetch(`${server.url}/broken`)
    await expect(response.text()).rejects.toThrow()
    expect(await (await fetch(`${server.url}/`)).text()).toBe('hello')
  })
})

describe.each(runtimes)('bodiless answers on the %s adapter', (runtime) => {
  test("HEAD answers GET's status and headers with no body; a 204 and a 304 have no body", async () => {
    const { server } = await start(runtime)
    const get = await fetch(`${server.url}/`)
    const head = await fetch(`${server.url}/`, { method: 'HEAD' })
    expect([head.status, head.headers.get('content-type'), await head.text()]).toEqual([get.status, get.headers.get('content-type'), ''])
    await get.text()
    const none = await fetch(`${server.url}/no-content`)
    expect([none.status, none.headers.get('x-kind'), await none.text()]).toEqual([204, 'none', ''])
    const same = await fetch(`${server.url}/not-modified`)
    expect([same.status, same.headers.get('etag'), await same.text()]).toEqual([304, '"v1"', ''])
  })
})
