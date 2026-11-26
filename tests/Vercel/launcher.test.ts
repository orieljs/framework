import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { LAUNCHER } from '../../src/Oriel/Vercel/launcher'

const dirs: string[] = []
const servers: Server[] = []
afterEach(async () => {
  vi.restoreAllMocks()
  for (const server of servers.splice(0)) await new Promise((resolve) => server.close(resolve))
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A function folder as `vercel:build` writes it: the app's code beside the launcher (index.mjs). */
function writeFunction(bootstrap: string, extra: Record<string, string> = {}): string {
  const base = mkdtempSync(join(import.meta.dirname, '.tmp-app-launcher-'))
  dirs.push(base)
  const files: Record<string, string> = {
    'index.mjs': LAUNCHER,
    'tsconfig.json': '{}',
    'package.json': JSON.stringify({ name: 'fn', type: 'module' }),
    'bootstrap/app.ts': bootstrap,
    'config/app.ts': `export default { name: 'Fn', env: 'production', debug: false, url: 'https://fn.test', key: 'base64:ZXhwb3J0LWZpeHR1cmUta2V5LTMyLWJ5dGVzLWxvbmc=' }\n`,
    'config/session.ts': `export default { driver: 'array' }\n`,
    'routes/web.ts': `import { Route } from '@orieljs/framework'\nRoute.get('/', () => 'from the function')\n`,
    ...extra,
  }
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(base, path)), { recursive: true })
    writeFileSync(join(base, path), content)
  }
  return base
}

const BOOTSTRAP = `import { dirname } from 'node:path'
import { Application } from '@orieljs/framework'
export async function createApplication() {
  ;(globalThis as { launcherBoots?: number }).launcherBoots = ((globalThis as { launcherBoots?: number }).launcherBoots ?? 0) + 1
  return Application.configure({ basePath: dirname(import.meta.dirname) }).withRouting({ web: 'routes/web.ts' }).create()
}
`

async function serve(base: string): Promise<string> {
  const { default: handler } = (await import(pathToFileURL(join(base, 'index.mjs')).href)) as { default: (req: unknown, res: unknown) => Promise<void> }
  const server = createServer((req, res) => void handler(req, res))
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

test("the launcher answers with the app's response, booting the app once", async () => {
  const url = await serve(writeFunction(BOOTSTRAP))
  const first = await fetch(`${url}/`)
  expect(first.status).toBe(200)
  expect(await first.text()).toBe('from the function')
  expect(await (await fetch(`${url}/`)).text()).toBe('from the function')
  expect((globalThis as { launcherBoots?: number }).launcherBoots).toBe(1)
})

test('a boot that fails answers a plain 500 and logs the error', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const url = await serve(writeFunction(`export async function createApplication() { throw new Error('APP_KEY is not set') }\n`))
  const response = await fetch(`${url}/`)
  expect(response.status).toBe(500)
  expect(await response.text()).toBe('Internal Server Error')
  expect(String(error.mock.calls[0]?.[0])).toContain('APP_KEY is not set')
})

test("logs go to stderr unless LOG_CHANNEL is set: Vercel's disk is read-only", async () => {
  const saved = process.env.LOG_CHANNEL
  const files = {
    'config/logging.ts': `import { env } from '@orieljs/framework'\nexport default { default: env('LOG_CHANNEL', 'stack') }\n`,
    'routes/web.ts': `import { Route, config } from '@orieljs/framework'\nRoute.get('/', () => String(config('logging.default')))\n`,
  }
  try {
    delete process.env.LOG_CHANNEL
    expect(await (await fetch(`${await serve(writeFunction(BOOTSTRAP, files))}/`)).text()).toBe('stderr')
    process.env.LOG_CHANNEL = 'daily'
    expect(await (await fetch(`${await serve(writeFunction(BOOTSTRAP, files))}/`)).text()).toBe('daily')
  } finally {
    if (saved === undefined) delete process.env.LOG_CHANNEL
    else process.env.LOG_CHANNEL = saved
  }
})

test("trusts Vercel's proxy, so URLs keep the browser's https and ip() is the visitor's", async () => {
  const route = `import { Route, request } from '@orieljs/framework'\nRoute.get('/where', () => \`\${request().url()} \${request().ip()}\`)\n`
  const forwarded = { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'fn.test', 'x-forwarded-for': '203.0.113.7' }
  const url = await serve(writeFunction(BOOTSTRAP, { 'routes/web.ts': route }))
  expect(await (await fetch(`${url}/where`, { headers: forwarded })).text()).toBe('https://fn.test/where 203.0.113.7')
  // An app that lists its own proxies keeps its list.
  const own = await serve(writeFunction(BOOTSTRAP, { 'routes/web.ts': route, 'config/http.ts': `export default { trusted_proxies: ['10.9.9.9'] }\n` }))
  expect(await (await fetch(`${own}/where`, { headers: forwarded })).text()).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/where /)
})

describe("Vercel's waitUntil", () => {
  const context = Symbol.for('@vercel/request-context')
  type Marked = typeof globalThis & { afterMarker?: string; [context]?: unknown }
  const later = {
    'routes/web.ts': `import { Bus, Route } from '@orieljs/framework'
Route.get('/later', () => {
  Bus.dispatchAfterResponse({
    handle: async () => {
      await new Promise((resolve) => setTimeout(resolve, 30))
      ;(globalThis as { afterMarker?: string }).afterMarker = 'ran'
    },
  })
  return 'answered'
})
`,
  }

  afterEach(() => {
    delete (globalThis as Marked)[context]
    delete (globalThis as Marked).afterMarker
  })

  /** Serves the function, noting what afterMarker was when each call of the handler resolved. */
  async function serveNoting(base: string) {
    const { default: handler } = (await import(pathToFileURL(join(base, 'index.mjs')).href)) as { default: (req: unknown, res: unknown) => Promise<void> }
    const atResolve: Array<string | undefined> = []
    const server = createServer((req, res) => void handler(req, res).then(() => void atResolve.push((globalThis as Marked).afterMarker)))
    servers.push(server)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, atResolve }
  }

  const until = async (check: () => boolean) => {
    for (let i = 0; i < 200 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 5))
  }

  test('hands a dispatchAfterResponse() job to waitUntil', async () => {
    const handed: Array<Promise<unknown>> = []
    ;(globalThis as Marked)[context] = { get: () => ({ waitUntil: (work: Promise<unknown>) => void handed.push(work) }) }
    const { url, atResolve } = await serveNoting(writeFunction(BOOTSTRAP, later))
    expect(await (await fetch(`${url}/later`)).text()).toBe('answered')
    await until(() => atResolve.length === 1)
    expect([atResolve, handed.length]).toEqual([[undefined], 1])
    await handed[0]
    expect((globalThis as Marked).afterMarker).toBe('ran')
  })

  test('with no request context it waits as before', async () => {
    const { url, atResolve } = await serveNoting(writeFunction(BOOTSTRAP, later))
    expect(await (await fetch(`${url}/later`)).text()).toBe('answered')
    await until(() => atResolve.length === 1)
    expect(atResolve).toEqual(['ran'])
  })
})
