import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Application } from '@orieljs/framework'
import { ConsoleKernel } from '@orieljs/framework/contracts'
import { afterEach, expect, test, vi } from 'vitest'
import { version } from '../../src/Oriel/Framework/package.json'

const dirs: string[] = []
afterEach(() => {
  vi.restoreAllMocks()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** An app under tests/ (so its files can import the framework), removed after the test. */
function writeApp(files: Record<string, string>): string {
  const base = mkdtempSync(join(import.meta.dirname, '.tmp-app-ide-'))
  dirs.push(base)
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(base, path)), { recursive: true })
    writeFileSync(join(base, path), content)
  }
  return base
}

const APP = {
  'config/app.ts': `import { env } from '@orieljs/framework'
export default { name: env('APP_NAME', 'Oriel'), env: 'local', debug: false, url: 'http://localhost', key: env('APP_KEY'), api_token: 'tok-ide-123' }
`,
  'config/database.ts': `import { env } from '@orieljs/framework'
export default { default: 'sqlite', connections: { sqlite: { driver: 'sqlite', database: ':memory:' }, mysql: { driver: 'mysql', password: env('DB_PASSWORD', '') } } }
`,
  '.env': 'APP_NAME="Ide App"\nAPP_KEY=base64:aWRlLWZpeHR1cmUta2V5LWlkZS1maXh0dXJlLWtleSE=\nDB_PASSWORD=fixture-db-secret\n',
  '.env.example': 'APP_NAME=Oriel\nAPP_KEY=\nDB_PASSWORD=\n',
  'routes/web.ts': `import { Route } from '@orieljs/framework'
Route.get('/', () => 'home').name('home')
Route.get('/posts/{post}', () => 'post').name('posts.show')
`,
  'resources/views/welcome.tsx': 'export default function Welcome() { return null }\n',
  'app/Live/Counter.tsx': `import { Component } from '@orieljs/framework'
export default class Counter extends Component {
  count = 0
  constructor() {
    super()
    console.log('counter constructed')
  }
  increment(): void { this.count++ }
  render() { return null }
}
`,
  'resources/js/pages/Posts/Show.tsx': 'export default function Show() { return null }\n',
}

async function ideInfo(basePath: string, routing = true) {
  const configured = Application.configure({ basePath })
  const app = await (routing ? configured.withRouting({ web: 'routes/web.ts' }) : configured).create()
  await app.boot()
  const kernel = app.make(ConsoleKernel)
  const code = await kernel.call('ide:info')
  return { code, output: kernel.output() }
}

test('ide:info describes the app as one JSON document', async () => {
  const base = writeApp(APP)
  const { code, output } = await ideInfo(base)
  expect(code).toBe(0)
  expect(output.trim().split('\n')).toHaveLength(1)
  const info = JSON.parse(output)
  expect(info.schema).toBe(1)
  expect(info.oriel).toMatchObject({ version, runtime: process.versions.bun ? 'bun' : 'node', basePath: base })
  expect(info.routes.map((route: { name: string | null }) => route.name)).toEqual(expect.arrayContaining(['home', 'posts.show']))
  expect(info.commands.map((command: { name: string }) => command.name)).toEqual(expect.arrayContaining(['ide:info', 'make:model', 'route:list']))
  expect(info.config).toContainEqual({ key: 'app.name', type: 'string', value: 'Ide App', file: 'config/app.ts' })
  expect(info.env).toContainEqual({ name: 'DB_PASSWORD', inEnv: true, inExample: true, example: '' })
  expect(info.views).toContainEqual({ name: 'welcome', file: 'resources/views/welcome.tsx' })
  expect(info.live).toEqual([{ name: 'counter', file: 'app/Live/Counter.tsx', actions: ['increment'], properties: ['count'] }])
  expect(info.rules).toEqual(expect.arrayContaining(['required', 'after_or_equal']))
  expect(info.inertia).toEqual({ pages: [{ name: 'Posts/Show', file: 'resources/js/pages/Posts/Show.tsx' }] })
})

test('nothing secret leaves the app: no .env value, no secret-looking setting', async () => {
  const { output } = await ideInfo(writeApp(APP))
  for (const secret of ['aWRlLWZpeHR1cmUta2V5', 'fixture-db-secret', 'tok-ide-123']) expect(output).not.toContain(secret)
})

test("what the app's code prints while it is described goes to stderr, not into the document", async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const { output } = await ideInfo(writeApp(APP))
  expect(() => JSON.parse(output)).not.toThrow()
  expect(log.mock.calls.flat()).not.toContain('counter constructed')
  expect(error.mock.calls.flat()).toContain('counter constructed')
})

test('a component that throws while it is built is listed without its actions, and the rest of the app is described', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const base = writeApp({
    ...APP,
    'app/Live/Broken.tsx': `import { Component } from '@orieljs/framework'
export default class Broken extends Component {
  constructor() {
    super()
    throw new Error('needs a request')
  }
  render() { return null }
}
`,
  })
  const { code, output } = await ideInfo(base)
  expect(code).toBe(0)
  const info = JSON.parse(output)
  expect(info.live).toEqual([
    { name: 'broken', file: 'app/Live/Broken.tsx', actions: [], properties: [] },
    { name: 'counter', file: 'app/Live/Counter.tsx', actions: ['increment'], properties: ['count'] },
  ])
  expect(info.routes.length).toBeGreaterThan(0)
  expect(error.mock.calls.flat().join(' ')).toContain('broken')
})

test('a bare app gives empty sections, not an error', async () => {
  const base = mkdtempSync(join(tmpdir(), 'oriel-ide-bare-'))
  dirs.push(base)
  const { code, output } = await ideInfo(base, false)
  expect(code).toBe(0)
  const info = JSON.parse(output)
  expect(info).toMatchObject({ routes: expect.any(Array), env: [], views: [], live: [], inertia: null })
})
