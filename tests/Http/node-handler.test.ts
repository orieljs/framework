import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { dirname, join } from 'node:path'
import { Application } from '@orieljs/framework'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { nodeRequestHandler } from '../../src/Oriel/Http/server/node'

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
