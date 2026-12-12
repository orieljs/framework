import type { HttpResponse } from '@orieljs/contracts'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ConfigRepository, ExceptionHandler, HttpKernel, Router } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { Application } from '@orieljs/foundation'
import { ErrorHandler, Kernel, extensionFromMime, mimeFromExtension, serve, servePublicFile, webSource, type RunningServer } from '@orieljs/http'
import { PipelineServiceProvider } from '@orieljs/pipeline'
import { BaseRouter } from '@orieljs/routing'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { publicFiles } from '../../src/Oriel/Http/server/static'

let base: string

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'oriel-public-'))
  mkdirSync(join(base, 'public', 'build', 'assets'), { recursive: true })
  writeFileSync(join(base, 'public', 'robots.txt'), 'User-agent: *')
  writeFileSync(join(base, 'public', 'build', 'assets', 'app-abc.js'), 'console.log(1)')
  writeFileSync(join(base, 'public', 'index.ts'), 'secret source')
  writeFileSync(join(base, 'public', '.env'), 'SECRET=1')
  mkdirSync(join(base, 'public', '.git'))
  writeFileSync(join(base, 'public', '.git', 'config'), '[core]')
  mkdirSync(join(base, 'public', '.well-known'))
  writeFileSync(join(base, 'public', '.well-known', 'security.txt'), 'Contact: mailto:security@example.com')
  writeFileSync(join(base, 'public', 'notes.txt.'), 'trailing dot')
  writeFileSync(join(base, 'public', 'notes.txt '), 'trailing space')
  writeFileSync(join(base, 'secret.txt'), 'outside public')
})

afterEach(() => rmSync(base, { recursive: true, force: true }))

const get = (path: string, method = 'GET') => servePublicFile(join(base, 'public'), new Request(`http://localhost${path}`, { method }))

describe('servePublicFile()', () => {
  test('serves an existing file with its type and length', async () => {
    const response = (await get('/robots.txt'))!
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8')
    expect(response.headers.get('content-length')).toBe('13')
    expect(await response.text()).toBe('User-agent: *')
  })

  test('hashed build assets are cached for a year', async () => {
    const response = (await get('/build/assets/app-abc.js'))!
    expect(response.headers.get('content-type')).toBe('text/javascript; charset=utf-8')
    expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
  })

  test('HEAD gets the headers without a body', async () => {
    const response = (await get('/robots.txt', 'HEAD'))!
    expect(response.body).toBeNull()
    expect(response.headers.get('content-length')).toBe('13')
  })

  test.each([
    ['/', 'the root'],
    ['/missing.txt', 'a missing file'],
    ['/build', 'a directory'],
    ['/index.ts', 'TypeScript source'],
    ['/INDEX.TS', 'TypeScript source in another case'],
    ['/index.ts/', 'TypeScript source behind a trailing slash'],
    ['/index.ts/.', 'TypeScript source behind a dot segment'],
    ['/index.ts%2F', 'TypeScript source behind an encoded slash'],
    ['/INDEX.TS/', 'TypeScript source in another case behind a trailing slash'],
    ['/index.ts%5C', 'TypeScript source behind an encoded backslash'],
    ['/notes.txt.', 'a name ending in a dot'],
    ['/notes.txt%20', 'a name ending in a space'],
    ['/.env', 'a dotfile'],
    ['/.env/', 'a dotfile behind a trailing slash'],
    ['/.git/config', 'a file in a dot folder'],
    ['/.well-known/../.env', 'a dotfile reached through .well-known'],
    ['/../secret.txt', 'a path outside public'],
    ['/%2e%2e/secret.txt', 'an encoded path outside public'],
  ])('passes %s (%s) to the application', async (path) => {
    expect(await get(path)).toBeUndefined()
  })

  test('serves public/.well-known/security.txt', async () => {
    const response = await get('/.well-known/security.txt')
    expect(response?.status).toBe(200)
    expect(await response!.text()).toBe('Contact: mailto:security@example.com')
  })

  test('only GET and HEAD are served', async () => {
    expect(await get('/robots.txt', 'POST')).toBeUndefined()
  })
})

describe('publicFiles(): one server\'s public folder', () => {
  afterEach(() => vi.useRealTimers())
  const files = (live: boolean) => publicFiles(join(base, 'public'), { live: () => live })
  const status = async (served: Promise<HttpResponse | Response | undefined>) => (await served)?.status

  test('a name written oddly still finds its file, live or not: percent-encoded, a dot segment, a query', async () => {
    for (const live of [true, false]) {
      const serving = files(live)
      for (const path of ['/%72obots.txt', '/./robots.txt', '/robots.txt?v=2', '/.well-known/../robots.txt']) {
        expect(await status(serving.serve(webSource(new Request(`http://localhost${path}`)))), `${path} (live: ${live})`).toBe(200)
      }
      expect(await serving.serve(webSource(new Request('http://localhost/plaintext')))).toBeUndefined()
    }
  })

  test('refuses what servePublicFile() refuses, live or not', async () => {
    for (const live of [true, false]) {
      const serving = files(live)
      for (const path of ['/index.ts', '/.env', '/.git/config', '/../secret.txt', '/notes.txt.', '/missing.txt', '/build', '/']) {
        expect(await serving.serve(webSource(new Request(`http://localhost${path}`))), `${path} (live: ${live})`).toBeUndefined()
      }
      expect(await serving.serve(webSource(new Request('http://localhost/robots.txt', { method: 'POST' })))).toBeUndefined()
      expect(await status(serving.serve(webSource(new Request('http://localhost/robots.txt'))))).toBe(200)
      expect(await status(serving.serve(webSource(new Request('http://localhost/.well-known/security.txt'))))).toBe(200)
    }
  })

  test('in local, a file added after start is served at once, and a removed one goes to the app', async () => {
    const serving = files(true)
    expect(await serving.serve(webSource(new Request('http://localhost/added.txt')))).toBeUndefined()
    writeFileSync(join(base, 'public', 'added.txt'), 'new')
    expect(await status(serving.serve(webSource(new Request('http://localhost/added.txt'))))).toBe(200)
    rmSync(join(base, 'public', 'added.txt'))
    expect(await serving.serve(webSource(new Request('http://localhost/added.txt')))).toBeUndefined()
  })

  test('in production, a file added under public/storage after start is served at once', async () => {
    mkdirSync(join(base, 'public', 'storage'))
    const serving = files(false)
    expect(await serving.serve(webSource(new Request('http://localhost/storage/avatar.png')))).toBeUndefined()
    writeFileSync(join(base, 'public', 'storage', 'avatar.png'), 'png')
    expect(await status(serving.serve(webSource(new Request('http://localhost/storage/avatar.png'))))).toBe(200)
  })

  test('in production, a new file at the top of public is served within a second', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const serving = files(false)
    expect(await serving.serve(webSource(new Request('http://localhost/fresh.txt')))).toBeUndefined()
    writeFileSync(join(base, 'public', 'fresh.txt'), 'fresh')
    vi.setSystemTime(Date.now() + 1001)
    expect(await status(serving.serve(webSource(new Request('http://localhost/fresh.txt'))))).toBe(200)
  })
})

describe('mime map', () => {
  test('knows source maps and fonts', () => {
    expect(mimeFromExtension('app.js.map')).toBe('application/json')
    expect(mimeFromExtension('a.otf')).toBe('font/otf')
    expect(mimeFromExtension('a.ttf')).toBe('font/ttf')
  })

  test('application/json still maps back to json', () => {
    expect(extensionFromMime('application/json')).toBe('json')
  })
})

describe('serve()', () => {
  const servers: RunningServer[] = []
  afterEach(async () => {
    await Promise.all(servers.splice(0).map((server) => server.close()))
    Container.setInstance(undefined)
  })

  async function start(publicPath?: string | false) {
    const app = new Application(base)
    app.instance(ConfigRepository, new Repository({}))
    await app.register(PipelineServiceProvider)
    const router = new BaseRouter(app)
    app.instance(Router, router)
    app.instance(HttpKernel, new Kernel(app))
    app.instance(ExceptionHandler, new ErrorHandler(app))
    router.get('/robots.txt', () => 'from the app')
    const server = await serve(app, { port: 0, signals: false, onListen: () => undefined, ...(publicPath !== undefined && { publicPath }) })
    servers.push(server)
    return server
  }

  test('answers with public files before the application', async () => {
    const server = await start()
    expect(await (await fetch(`${server.url}/robots.txt`)).text()).toBe('User-agent: *')
  })

  test('publicPath: false sends everything to the application', async () => {
    const server = await start(false)
    expect(await (await fetch(`${server.url}/robots.txt`)).text()).toBe('from the app')
  })
})
