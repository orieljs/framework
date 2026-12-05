import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Application } from '@orieljs/framework'
import { ClassNames } from '@orieljs/framework/contracts'
import { afterEach, describe, expect, test, vi } from 'vitest'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const MAP = { flex: 'k2a9', 'items-center': 'p0zz', 'opacity-50': 'q7m1' }

const ROUTES = `import { Route } from '@orieljs/framework'
const html = (body: string) => new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8', 'content-length': String(body.length) } })
Route.get('/page', () => html('<div class="flex items-center x"><button o:loading-class="opacity-50">Go</button></div>'))
Route.get('/json', () => Response.json({ class: 'flex', html: '<div class="flex"></div>' }))
Route.get('/text', () => new Response('<div class="flex">', { headers: { 'content-type': 'text/plain' } }))
Route.get('/css', () => new Response('.flex{display:flex}', { headers: { 'content-type': 'text/css' } }))
Route.get('/redirect', () => new Response(null, { status: 302, headers: { location: '/flex' } }))
// cache.headers answers a matching If-None-Match with a 304; the outer middleware then adds a cookie, so the kernel sends
// the page cache.headers held back instead.
class AddsCookie {
  async handle(request: unknown, next: (request: unknown) => Promise<Response>): Promise<Response> {
    const response = await next(request)
    const headers = new Headers(response.headers)
    headers.append('set-cookie', 'seen=1; Path=/')
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
  }
}
Route.get('/cached', () => html('<div class="flex">cached</div>')).middleware(AddsCookie, 'cache.headers:etag')
Route.get('/stream', () => {
  const chunks = ['<div cla', 'ss="flex">x</div><scr', 'ipt>let a = "<b class=\\'flex\\'>"</scr', 'ipt><p class="items-center">', '</p>']
  const stream = new ReadableStream({ start(controller) { for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk)); controller.close() } })
  return new Response(stream, { headers: { 'content-type': 'text/html' } })
})
`

function writeApp(files: Record<string, string> = {}): string {
  const base = mkdtempSync(join(import.meta.dirname, '.tmp-app-class-names-'))
  dirs.push(base)
  const all: Record<string, string> = {
    'config/app.ts': `export default { name: 'Classes', env: 'production', debug: false, url: 'http://localhost', key: 'base64:ZXhwb3J0LWZpeHR1cmUta2V5LTMyLWJ5dGVzLWxvbmc=' }\n`,
    'routes/api.ts': ROUTES,
    'bootstrap/cache/classes.json': JSON.stringify({ version: 1, classes: MAP }),
    ...files,
  }
  for (const [path, content] of Object.entries(all)) {
    mkdirSync(dirname(join(base, path)), { recursive: true })
    writeFileSync(join(base, path), content)
  }
  return base
}

async function boot(base: string) {
  const app = await Application.configure({ basePath: base }).withRouting({ api: 'routes/api.ts' }).create()
  await app.boot()
  return { app, get: (path: string) => app.handle(new Request(`http://localhost/api${path}`)) }
}

describe('a scrambled build (bootstrap/cache/classes.json)', () => {
  test("HTML responses use the short names, Live's class attributes too", async () => {
    const { get } = await boot(writeApp())
    const response = await get('/page')
    expect(await response.text()).toBe('<div class="k2a9 p0zz x"><button o:loading-class="q7m1">Go</button></div>')
    expect(response.headers.get('content-length')).toBeNull()
  })

  test('JSON, other text, CSS and redirects are left alone', async () => {
    const { get } = await boot(writeApp())
    expect(await (await get('/json')).json()).toEqual({ class: 'flex', html: '<div class="flex"></div>' })
    expect(await (await get('/text')).text()).toBe('<div class="flex">')
    expect(await (await get('/css')).text()).toBe('.flex{display:flex}')
    const redirect = await get('/redirect')
    expect(redirect.status).toBe(302)
    expect(redirect.headers.get('location')).toBe('/flex')
  })

  test('a page cache.headers held back behind a 304, sent because a cookie was added on its way out, is renamed too', async () => {
    const { app } = await boot(writeApp())
    const etag = `"${createHash('md5').update('<div class="flex">cached</div>').digest('hex')}"`
    const response = await app.handle(new Request('http://localhost/api/cached', { headers: { 'if-none-match': etag } }))
    expect(response.status).toBe(200)
    expect(response.headers.getSetCookie()).toEqual(['seen=1; Path=/'])
    expect(await response.text()).toBe('<div class="k2a9">cached</div>')
  })

  test('a streamed page is renamed chunk by chunk, a tag cut across chunks included, its scripts untouched', async () => {
    const { get } = await boot(writeApp())
    expect(await (await get('/stream')).text()).toBe(`<div class="k2a9">x</div><script>let a = "<b class='flex'>"</script><p class="p0zz"></p>`)
  })

  test('the ClassNames contract renames HTML for other code (Live)', async () => {
    const { app } = await boot(writeApp())
    expect(app.make(ClassNames).html('<i class="flex">')).toBe('<i class="k2a9">')
  })

  test('in production the class map is checked at most once a second: a classes.json written later is read after a second, not before', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const base = writeApp()
      const { get } = await boot(base)
      expect(await (await get('/page')).text()).toContain('class="k2a9 p0zz x"')
      writeFileSync(join(base, 'bootstrap/cache/classes.json'), JSON.stringify({ version: 1, classes: { flex: 'zz11' } }))
      const later = new Date(Date.now() + 5000)
      utimesSync(join(base, 'bootstrap/cache/classes.json'), later, later)
      expect(await (await get('/page')).text()).toContain('class="k2a9 p0zz x"')
      vi.setSystemTime(Date.now() + 1001)
      expect(await (await get('/page')).text()).toContain('class="zz11 items-center x"')
    } finally {
      vi.useRealTimers()
    }
  })

  test('outside production a new build\'s names are read at the next page, and public/hot turns renaming off', async () => {
    const config = `export default { name: 'Classes', env: 'local', debug: false, url: 'http://localhost', key: 'base64:ZXhwb3J0LWZpeHR1cmUta2V5LTMyLWJ5dGVzLWxvbmc=' }\n`
    const base = writeApp({ 'config/app.ts': config })
    const { get } = await boot(base)
    expect(await (await get('/page')).text()).toContain('class="k2a9 p0zz x"')
    writeFileSync(join(base, 'bootstrap/cache/classes.json'), JSON.stringify({ version: 1, classes: { flex: 'zz11' } }))
    const later = new Date(Date.now() + 5000)
    utimesSync(join(base, 'bootstrap/cache/classes.json'), later, later)
    expect(await (await get('/page')).text()).toContain('class="zz11 items-center x"')
    mkdirSync(join(base, 'public'), { recursive: true })
    writeFileSync(join(base, 'public/hot'), 'http://localhost:5173')
    expect(await (await get('/page')).text()).toContain('class="flex items-center x"')
  })
})

describe('no scrambled build', () => {
  test('without a class map, pages come back as they were', async () => {
    const base = writeApp()
    rmSync(join(base, 'bootstrap/cache/classes.json'))
    const { get, app } = await boot(base)
    expect(await (await get('/page')).text()).toBe('<div class="flex items-center x"><button o:loading-class="opacity-50">Go</button></div>')
    expect(app.make(ClassNames).html('<i class="flex">')).toBe('<i class="flex">')
  })

  test("an app running its tests (APP_ENV=testing) sees the names it wrote, even after npm run build", async () => {
    const config = `export default { name: 'Classes', env: 'testing', debug: false, url: 'http://localhost', key: 'base64:ZXhwb3J0LWZpeHR1cmUta2V5LTMyLWJ5dGVzLWxvbmc=' }\n`
    const { get, app } = await boot(writeApp({ 'config/app.ts': config }))
    expect(await (await get('/page')).text()).toContain('class="flex items-center x"')
    expect(app.make(ClassNames).active).toBe(false)
  })

  test("a test that switches the app to another environment (config({ 'app.env': 'local' })) still sees the names it wrote", async () => {
    const saved = process.env.APP_ENV
    process.env.APP_ENV = 'testing'
    try {
      const config = `export default { name: 'Classes', env: 'local', debug: false, url: 'http://localhost', key: 'base64:ZXhwb3J0LWZpeHR1cmUta2V5LTMyLWJ5dGVzLWxvbmc=' }\n`
      const { get } = await boot(writeApp({ 'config/app.ts': config }))
      expect(await (await get('/page')).text()).toContain('class="flex items-center x"')
    } finally {
      if (saved === undefined) delete process.env.APP_ENV
      else process.env.APP_ENV = saved
    }
  })

  test('while the Vite dev server runs (public/hot), the map is ignored: dev CSS keeps its names', async () => {
    const { get } = await boot(writeApp({ 'public/hot': 'http://localhost:5173' }))
    expect(await (await get('/page')).text()).toContain('class="flex items-center x"')
  })
})
