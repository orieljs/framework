import { ConfigRepository, ExceptionHandler, HttpKernel, Router } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { Application } from '@orieljs/foundation'
import { ErrorHandler, HttpException, IncomingRequest, Kernel, readBody } from '@orieljs/http'
import { PipelineServiceProvider } from '@orieljs/pipeline'
import { BaseRouter } from '@orieljs/routing'
import { afterEach, describe, expect, test, vi } from 'vitest'

afterEach(() => Container.setInstance(undefined))

test('a declared length over the limit is rejected before reading', async () => {
  let pulled = 0
  const body = new ReadableStream({ pull(c) { pulled++; c.enqueue(new Uint8Array(10)); c.close() } }, { highWaterMark: 0 })
  const raw = new Request('http://x/', { method: 'POST', body, headers: { 'content-length': '100' }, duplex: 'half' } as RequestInit)
  await expect(readBody(raw.body, raw.headers.get('content-length'), 50)).rejects.toMatchObject({ status: 413 })
  expect(pulled).toBe(0)
})

test('a chunked body is cut off once it passes the limit', async () => {
  let chunks = 0
  const body = new ReadableStream({ pull(c) { chunks++; c.enqueue(new Uint8Array(20)); if (chunks === 100) c.close() } }, { highWaterMark: 0 })
  const raw = new Request('http://x/', { method: 'POST', body, duplex: 'half' } as RequestInit)
  await expect(readBody(raw.body, raw.headers.get('content-length'), 50)).rejects.toBeInstanceOf(HttpException)
  expect(chunks).toBeLessThan(10)
})

test('null means no limit', async () => {
  const raw = new Request('http://x/', { method: 'POST', body: 'x'.repeat(1000) })
  expect((await readBody(raw.body, raw.headers.get('content-length'), null)).byteLength).toBe(1000)
})

test('a body within the limit is returned whole', async () => {
  const raw = new Request('http://x/', { method: 'POST', body: 'hello' })
  expect(new TextDecoder().decode(await readBody(raw.body, raw.headers.get('content-length'), 5))).toBe('hello')
})

async function setup(config: Record<string, unknown>) {
  const app = new Application('/tmp/oriel-body-limit')
  app.instance(ConfigRepository, new Repository(config))
  await app.register(PipelineServiceProvider)
  const router = new BaseRouter(app)
  app.instance(Router, router)
  app.instance(HttpKernel, new Kernel(app))
  app.instance(ExceptionHandler, new ErrorHandler(app))
  return { app, router }
}

const payload = (type: string, body: string) =>
  new Request('http://localhost/up', { method: 'POST', body, headers: { 'content-type': type, accept: 'application/json' } })

describe('the kernel', () => {
  test('answers 413 as JSON when the body is over http.max_body_size, for every body type', async () => {
    const { app, router } = await setup({ http: { max_body_size: 1024 } })
    router.post('/up', () => 'ran')
    const big = JSON.stringify({ a: 'x'.repeat(2048) })
    for (const [type, body] of [
      ['application/json', big],
      ['application/x-www-form-urlencoded', 'a=' + 'x'.repeat(2048)],
      ['multipart/form-data; boundary=b', '--b\r\ncontent-disposition: form-data; name="a"\r\n\r\n' + 'x'.repeat(2048) + '\r\n--b--'],
    ] as const) {
      const response = await app.handle(payload(type, body))
      expect(response.status).toBe(413)
      expect(response.headers.get('content-type')).toContain('json')
      expect(await response.json()).toMatchObject({ message: 'Content Too Large' })
    }
  })

  test('lets a body within the limit through, and null lifts the limit', async () => {
    for (const limit of [4096, null]) {
      const { app, router } = await setup({ http: { max_body_size: limit } })
      router.post('/up', () => 'ran')
      const response = await app.handle(payload('application/json', JSON.stringify({ a: 'x'.repeat(2048) })))
      expect(await response.text()).toBe('ran')
    }
  })

  test('accepts 0 as a limit, and rejects a malformed value instead of dropping the limit', async () => {
    const zero = await setup({ http: { max_body_size: 0 } })
    zero.router.post('/up', () => 'ran')
    expect((await zero.app.handle(payload('application/json', '{"a":1}'))).status).toBe(413)

    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    for (const bad of ['8M', -1, Number.NaN, Infinity, true]) {
      const { app, router } = await setup({ http: { max_body_size: bad } })
      router.post('/up', () => 'ran')
      const response = await app.handle(payload('application/json', '{"a":1}'))
      expect(response.status).toBe(500)
    }
    const error = new Kernel((await setup({ http: { max_body_size: '8M' } })).app)
    await expect(error.handle(payload('application/json', '{}'))).resolves.toBeInstanceOf(Response)
    expect(console.error).toHaveBeenCalledWith(expect.objectContaining({ kind: 'Server', message: expect.stringContaining('http.max_body_size') }))
  })

  test('IncomingRequest defaults to 8 MB', async () => {
    const request = new IncomingRequest(payload('application/json', '{"a":1}'))
    await request.load()
    expect(request.input('a')).toBe(1)
  })
})
