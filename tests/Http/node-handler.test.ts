import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, request, ServerResponse, type IncomingMessage, type Server } from 'node:http'
import { connect, type AddressInfo } from 'node:net'
import { dirname, join } from 'node:path'
import { ExceptionHandler, HttpKernel } from '@orieljs/contracts'
import { Application, HttpKernelImpl, HttpResponse } from '@orieljs/framework'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { nodeRequestHandler, requestBody } from '../../src/Oriel/Http/server/node'
import { nodeSource } from '../../src/Oriel/Http/server/nodeSource'

const dirs: string[] = []
const servers: Server[] = []
afterEach(async () => {
  vi.restoreAllMocks()
  for (const server of servers.splice(0)) await new Promise((resolve) => server.close(resolve))
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function writeApp(files: Record<string, string>): string {
  const base = mkdtempSync(join(import.meta.dirname, '.tmp-app-node-handler-'))
  dirs.push(base)
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(base, path)), { recursive: true })
    writeFileSync(join(base, path), content)
  }
  return base
}

test("a node:http server with the handler answers like serve's", async () => {
  const base = writeApp({
    'config/app.ts': `export default { name: 'Handler', env: 'production', debug: false, url: 'http://localhost', key: 'base64:ZXhwb3J0LWZpeHR1cmUta2V5LTMyLWJ5dGVzLWxvbmc=' }\n`,
    'config/session.ts': `export default { driver: 'array' }\n`,
    'routes/api.ts': `import { Route, request } from '@orieljs/framework'
Route.get('/hello', () => 'hello')
Route.post('/echo', async () => await request().input('message'))
Route.get('/cookies', () => new Response('ok', { headers: [['set-cookie', 'a=1; Path=/'], ['set-cookie', 'b=2; Path=/']] }))
`,
    'public/robots.txt': 'User-agent: *\n',
  })
  const app = await Application.configure({ basePath: base }).withRouting({ api: 'routes/api.ts' }).create()
  await app.boot()
  const server = createServer(nodeRequestHandler(app, { publicPath: join(base, 'public'), fallbackHost: 'localhost' }))
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

  expect(await (await fetch(`${url}/api/hello`)).text()).toBe('hello')
  const echo = await fetch(`${url}/api/echo`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: 'sent' }) })
  expect(await echo.text()).toBe('sent')
  expect(await (await fetch(`${url}/robots.txt`)).text()).toBe('User-agent: *\n')
  const cookies = await fetch(`${url}/api/cookies`)
  expect(cookies.headers.getSetCookie()).toEqual(['a=1; Path=/', 'b=2; Path=/'])
})

describe('the terminate work', () => {
  /** An app whose terminating callback waits on a gate (or throws), served through the handler with the given waitUntil. */
  async function gated(waitUntil?: () => ((work: Promise<unknown>) => void) | undefined, fails = false) {
    const base = writeApp({
      'config/app.ts': `export default { name: 'Handler', env: 'production', debug: false, url: 'http://localhost', key: 'base64:ZXhwb3J0LWZpeHR1cmUta2V5LTMyLWJ5dGVzLWxvbmc=' }\n`,
      'config/session.ts': `export default { driver: 'array' }\n`,
      'routes/api.ts': `import { Route } from '@orieljs/framework'\nRoute.get('/hello', () => 'hello')\n`,
    })
    const app = await Application.configure({ basePath: base }).withRouting({ api: 'routes/api.ts' }).create()
    await app.boot()
    const log: string[] = []
    let open!: () => void
    const gate = new Promise<void>((resolve) => (open = resolve))
    app.terminating(async () => {
      await gate
      if (fails) throw new Error('terminate failed')
      log.push('terminated')
    })
    const handler = nodeRequestHandler(app, { fallbackHost: 'localhost', ...(waitUntil === undefined ? {} : { waitUntil }) })
    const done: Array<Promise<void>> = []
    const server = createServer((req, res) => void done.push(handler(req, res).then(() => void log.push('handler resolved'))))
    servers.push(server)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    return { url, log, open, done }
  }

  test('with waitUntil, the handler resolves once the response is written and hands it the terminate work', async () => {
    const handed: Array<Promise<unknown>> = []
    const { url, log, open, done } = await gated(() => (work) => void handed.push(work))
    expect(await (await fetch(`${url}/api/hello`)).text()).toBe('hello')
    await done[0]
    expect([log, handed.length]).toEqual([['handler resolved'], 1])
    open()
    await handed[0]
    expect(log).toEqual(['handler resolved', 'terminated'])
  })

  test('a terminate step that throws there is logged', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const handed: Array<Promise<unknown>> = []
    const { url, open, done } = await gated(() => (work) => void handed.push(work), true)
    await (await fetch(`${url}/api/hello`)).text()
    await done[0]
    open()
    await expect(handed[0]).resolves.toBeUndefined()
    expect(String(error.mock.calls[0]?.[0])).toContain('terminate failed')
  })

  test('without it, the handler waits as before', async () => {
    const { url, log, open, done } = await gated(() => undefined)
    expect(await (await fetch(`${url}/api/hello`)).text()).toBe('hello')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(log).toEqual([])
    open()
    await done[0]
    expect(log).toEqual(['terminated', 'handler resolved'])
  })
})

describe('writing answers on Node', () => {
  const marks = globalThis as unknown as { orielCancelled?: string[]; orielTerminated?: number }

  async function served() {
    marks.orielCancelled = []
    marks.orielTerminated = 0
    const base = writeApp({
      'config/app.ts': `export default { name: 'Writes', env: 'production', debug: false, url: 'http://localhost', key: 'base64:ZXhwb3J0LWZpeHR1cmUta2V5LTMyLWJ5dGVzLWxvbmc=' }\n`,
      'config/session.ts': `export default { driver: 'array' }\n`,
      'routes/api.ts': `import { Route, response } from '@orieljs/framework'
const marks = globalThis as unknown as { orielCancelled: string[] }
const encode = (text: string) => new TextEncoder().encode(text)
const tracked = (name: string, start: (c: ReadableStreamDefaultController<Uint8Array>) => unknown) =>
  new ReadableStream<Uint8Array>({ start, cancel: () => void marks.orielCancelled.push(name) })
Route.get('/text', () => 'hello world')
Route.get('/bytes', () => response(encode('some bytes')))
Route.get('/stream', () => response().stream(tracked('stream', (c) => { c.enqueue(encode('streamed')); c.close() })))
Route.get('/slow', () =>
  new Response(tracked('slow', async (c) => {
    c.enqueue(encode('a'))
    await new Promise((resolve) => setTimeout(resolve, 300))
    c.enqueue(encode('b'))
    c.close()
  })),
)
Route.get('/endless', () => new Response(tracked('endless', (c) => void c.enqueue(encode('first')))))
Route.get('/cookies', () => new Response('ok', { headers: [['set-cookie', 'a=1'], ['set-cookie', 'b=2'], ['set-cookie', 'c=3']] }))
`,
      'public/file.txt': 'a public file\n',
    })
    const app = await Application.configure({ basePath: base }).withRouting({ api: 'routes/api.ts' }).create()
    app.terminating(() => void (marks.orielTerminated! += 1))
    await app.boot()
    const server = createServer(nodeRequestHandler(app, { publicPath: join(base, 'public'), fallbackHost: 'localhost' }))
    servers.push(server)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  }

  /** A raw node:http request, so headers come as sent. */
  function raw(url: string, method = 'GET'): Promise<{ status: number; rawHeaders: string[]; body: string }> {
    return new Promise((resolve, reject) => {
      const req = request(url, { method }, (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (chunk: string) => (body += chunk))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, rawHeaders: res.rawHeaders, body }))
      })
      req.on('error', reject)
      req.end()
    })
  }
  const header = (rawHeaders: string[], name: string) =>
    rawHeaders.filter((_, i) => i % 2 === 0 && rawHeaders[i]!.toLowerCase() === name).length > 0
      ? rawHeaders[rawHeaders.findIndex((value, i) => i % 2 === 0 && value.toLowerCase() === name) + 1]
      : undefined

  test("a slow stream's first chunk arrives before it ends", async () => {
    const url = await served()
    const started = Date.now()
    const response = await fetch(`${url}/api/slow`)
    const reader = response.body!.getReader()
    const first = await reader.read()
    expect(new TextDecoder().decode(first.value)).toBe('a')
    expect(Date.now() - started).toBeLessThan(250)
    let rest = ''
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) rest += new TextDecoder().decode(chunk.value)
    expect(rest).toBe('b')
  })

  test('three Set-Cookie headers arrive as three headers', async () => {
    const url = await served()
    const { rawHeaders } = await raw(`${url}/api/cookies`)
    const cookies = rawHeaders.filter((_, i) => i % 2 === 1 && rawHeaders[i - 1]!.toLowerCase() === 'set-cookie')
    expect(cookies).toEqual(['a=1', 'b=2', 'c=3'])
  })

  test("HEAD answers each body kind with GET's headers and no body", async () => {
    const url = await served()
    for (const path of ['/api/text', '/api/bytes', '/file.txt']) {
      const get = await raw(`${url}${path}`)
      const head = await raw(`${url}${path}`, 'HEAD')
      expect([head.status, head.body]).toEqual([200, ''])
      expect(header(head.rawHeaders, 'content-length')).toBe(header(get.rawHeaders, 'content-length'))
      expect(header(head.rawHeaders, 'content-type')).toBe(header(get.rawHeaders, 'content-type'))
    }
    const files = () => process.getActiveResourcesInfo().filter((kind) => kind === 'FileHandle').length
    const before = files()
    await raw(`${url}/file.txt`, 'HEAD')
    expect(files()).toBe(before)
    const stream = await raw(`${url}/api/stream`, 'HEAD')
    expect([stream.status, stream.body]).toEqual([200, ''])
    expect(marks.orielCancelled).toContain('stream')
  })

  test('a client gone mid-stream cancels the body, and the terminate work runs once', async () => {
    const url = await served()
    await new Promise<void>((resolve, reject) => {
      const req = request(`${url}/api/endless`, (res) => {
        res.once('data', () => {
          req.destroy()
          resolve()
        })
      })
      req.on('error', () => undefined)
      req.on('close', () => resolve())
      req.end()
      setTimeout(() => reject(new Error('no first chunk')), 2000)
    })
    const until = Date.now() + 2000
    while (!marks.orielCancelled!.includes('endless') && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 20))
    expect(marks.orielCancelled).toContain('endless')
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(marks.orielTerminated).toBe(1)
  })

  test('a request whose address cannot be read is a plain 400, before the app', async () => {
    const url = await served()
    const { port } = new URL(url)
    const answer = await new Promise<string>((resolve, reject) => {
      const socket = connect(Number(port), '127.0.0.1', () => socket.end('GET /api/text HTTP/1.1\r\nHost: bad host\r\nConnection: close\r\n\r\n'))
      let text = ''
      socket.on('data', (chunk) => (text += chunk))
      socket.on('end', () => resolve(text))
      socket.on('error', reject)
    })
    expect(answer.split('\r\n')[0]).toBe('HTTP/1.1 400 Bad Request')
    expect(answer.endsWith('Bad Request')).toBe(true)
  })

  test('a text answer goes out in one write with Content-Length', async () => {
    const url = await served()
    const writes = vi.spyOn(ServerResponse.prototype, 'write')
    const ends = vi.spyOn(ServerResponse.prototype, 'end')
    const { body, rawHeaders } = await raw(`${url}/api/text`)
    expect(body).toBe('hello world')
    expect(header(rawHeaders, 'content-length')).toBe('11')
    expect(writes).not.toHaveBeenCalled()
    expect(ends).toHaveBeenCalledTimes(1)
  })
})

describe('request bodies on Node', () => {
  /** A bare node:http server running `handle` per request. */
  async function bare(handle: (req: IncomingMessage, res: ServerResponse) => Promise<void>) {
    const server = createServer((req, res) => void handle(req, res).catch((error: unknown) => res.end(`failed: ${String(error)}`)))
    servers.push(server)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    return (server.address() as AddressInfo).port
  }

  test('the source hands out one body stream, and toWeb() reads the same one', async () => {
    const port = await bare(async (req, res) => {
      const source = nodeSource(req, res, 'localhost')
      const first = source.body()
      const same = first === source.body()
      const text = await source.toWeb().text()
      res.end(JSON.stringify({ same, text, listeners: req.listenerCount('data') }))
    })
    const answer = await fetch(`http://127.0.0.1:${port}/`, { method: 'POST', body: 'x'.repeat(100_000) })
    expect(await answer.json()).toEqual({ same: true, text: 'x'.repeat(100_000), listeners: 0 })
  })

  test('a body stream made after the client left fails at once instead of waiting forever', async () => {
    let outcome!: Promise<string>
    let left!: () => void
    const gone = new Promise<void>((resolve) => (left = resolve))
    const port = await bare(async (req) => {
      req.once('close', () => {
        const read = new Response(requestBody(req)).text().then(() => 'read', (error: unknown) => `failed: ${(error as Error).message}`)
        outcome = Promise.race([read, new Promise<string>((resolve) => setTimeout(() => resolve('hung'), 1000))])
        left()
      })
    })
    const socket = connect(port, '127.0.0.1', () => {
      socket.write('POST / HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/octet-stream\r\nContent-Length: 100\r\n\r\npart')
      setTimeout(() => socket.destroy(), 50)
    })
    socket.on('error', () => undefined)
    await gone
    expect(await outcome).toMatch(/^failed: /)
  })
})

describe('answers, kernels and reused responses on Node', () => {
  const config = {
    'config/app.ts': `export default { name: 'Edges', env: 'production', debug: false, url: 'http://localhost', key: 'base64:ZXhwb3J0LWZpeHR1cmUta2V5LTMyLWJ5dGVzLWxvbmc=' }\n`,
    'config/session.ts': `export default { driver: 'array' }\n`,
  }

  async function serveApp(routes: string, setup?: (app: Application) => void) {
    const base = writeApp({ ...config, 'routes/api.ts': routes })
    const app = await Application.configure({ basePath: base }).withRouting({ api: 'routes/api.ts' }).create()
    setup?.(app)
    await app.boot()
    const server = createServer(nodeRequestHandler(app, { fallbackHost: 'localhost' }))
    servers.push(server)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    return { app, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }
  }

  test("a header Node can't write is a logged 500, not a reset connection", async () => {
    const { url } = await serveApp(`import { Route } from '@orieljs/framework'\nRoute.get('/ok', () => 'ok')\n`)
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.spyOn(ServerResponse.prototype, 'setHeader').mockImplementationOnce(() => {
      throw new TypeError('Invalid character in header content')
    })
    const answer = await fetch(`${url}/api/ok`)
    expect(answer.status).toBe(500)
    expect(errors).toHaveBeenCalled()
  })

  test("a file that can't be opened is a logged 500, not a reset connection", async () => {
    const routes = `import { Route, HttpResponse } from '@orieljs/framework'
Route.get('/gone', () => new HttpResponse({ kind: 'file', path: '/nowhere/gone.txt', size: 4 }, { headers: { 'Content-Length': '4', 'Content-Type': 'text/csv' } }))
`
    const { url } = await serveApp(routes)
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const answer = await fetch(`${url}/api/gone`)
    expect(answer.status).toBe(500)
    expect(answer.headers.get('content-type')).not.toBe('text/csv')
    expect(String(errors.mock.calls[0]?.[0])).toMatch(/ENOENT/)
  })

  test('a file answer sends its range and lets go of the file', async () => {
    const base = writeApp({ 'letters.txt': 'abcdefghij' })
    const path = JSON.stringify(join(base, 'letters.txt'))
    const routes = `import { Route, HttpResponse } from '@orieljs/framework'
Route.get('/whole', () => new HttpResponse({ kind: 'file', path: ${path}, size: 10 }))
Route.get('/part', () => new HttpResponse({ kind: 'file', path: ${path}, size: 10, start: 2, end: 4 }, { status: 206 }))
`
    const { url } = await serveApp(routes)
    const open = () => process.getActiveResourcesInfo().filter((kind) => kind === 'FileHandle').length
    const before = open()
    expect(await (await fetch(`${url}/api/whole`)).text()).toBe('abcdefghij')
    expect(await (await fetch(`${url}/api/part`)).text()).toBe('cde')
    await vi.waitFor(() => expect(open()).toBe(before))
  })

  test('a string answer with no type is text/plain;charset=UTF-8, as it is on Bun and in tests', async () => {
    const routes = `import { Route, HttpResponse } from '@orieljs/framework'\nRoute.get('/bare', () => new HttpResponse('plain'))\n`
    const { app, url } = await serveApp(routes)
    expect((await fetch(`${url}/api/bare`)).headers.get('content-type')).toBe('text/plain;charset=UTF-8')
    expect((await app.handle(new Request('http://localhost/api/bare'))).headers.get('content-type')).toBe('text/plain;charset=UTF-8')
  })

  test("a kernel written for beta.2 (handle() only) answers under the Node server, and its terminate() gets a web Request", async () => {
    const seen: string[] = []
    const { url } = await serveApp(`export {}\n`, (app) => {
      app.instance(HttpKernel, {
        handle: async (request: Request) => new Response(`old kernel: ${new URL(request.url).pathname}`),
        terminate: async (request: Request) => void seen.push(new URL(request.url).pathname),
      } as unknown as HttpKernel)
    })
    expect(await (await fetch(`${url}/anything`)).text()).toBe('old kernel: /anything')
    const until = Date.now() + 1000
    while (seen.length === 0 && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 20))
    expect(seen).toEqual(['/anything'])
  })

  test('a Kernel subclass that overrides handle() runs its override under the Node server', async () => {
    const { url } = await serveApp(`import { Route } from '@orieljs/framework'\nRoute.get('/ok', () => 'ok')\n`, (app) => {
      class Custom extends HttpKernelImpl {
        override async handle(request: Request): Promise<Response> {
          const response = await super.handle(request)
          response.headers.set('x-custom', 'yes')
          return response
        }
      }
      app.singleton(HttpKernel, () => new Custom(app))
    })
    const answer = await fetch(`${url}/api/ok`)
    expect(await answer.text()).toBe('ok')
    expect(answer.headers.get('x-custom')).toBe('yes')
  })

  test("a response object answered twice is a logged 500 the second time, so one visitor's cookies never reach another", async () => {
    const routes = `import { Route, request, response } from '@orieljs/framework'
const shared = response('shared')
Route.get('/shared', () => {
  shared.headers.append('set-cookie', \`visitor=\${String(request().query('v'))}\`)
  return shared
})
`
    const reported: unknown[] = []
    const { url } = await serveApp(routes, (app) => {
      app.instance(ExceptionHandler, { report: async (error: unknown) => void reported.push(error), render: async () => new HttpResponse('', { status: 500 }) } as unknown as ExceptionHandler)
    })
    const first = await fetch(`${url}/api/shared?v=1`)
    expect(first.status).toBe(200)
    expect(first.headers.getSetCookie()).toEqual(['visitor=1'])
    const second = await fetch(`${url}/api/shared?v=2`)
    expect(second.status).toBe(500)
    expect(second.headers.getSetCookie()).toEqual([])
    expect(String(reported[0])).toMatch(/returned for a second request/)
  })
})
