import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Application } from '@orieljs/framework'
import { ConsoleKernel } from '@orieljs/framework/contracts'
import { afterEach, expect, test } from 'vitest'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** An app under tests/ (so its files can import the framework), removed after the test. */
function writeApp(files: Record<string, string>): string {
  const base = mkdtempSync(join(import.meta.dirname, '.tmp-app-export-command-'))
  dirs.push(base)
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(base, path)), { recursive: true })
    writeFileSync(join(base, path), content)
  }
  return base
}

const APP = {
  'config/app.ts': `export default { name: 'Export', env: 'production', debug: false, url: 'https://app.test', key: 'base64:ZXhwb3J0LWZpeHR1cmUta2V5LTMyLWJ5dGVzLWxvbmc=' }\n`,
  'config/session.ts': `export default { driver: 'array' }\n`,
  'routes/web.ts': `import { Route, redirect } from '@orieljs/framework'
Route.get('/', () => '<a href="/about">About</a><a href="/old">Old</a>')
Route.get('/about', () => 'About')
Route.get('/old', () => redirect('/about'))
Route.get('/extra', () => 'Extra')
Route.get('/broken', () => { throw new Error('boom') })
`,
}

async function oriel(base: string, command: string, parameters: Record<string, string> = {}) {
  const app = await Application.configure({ basePath: base }).withRouting({ web: 'routes/web.ts' }).create()
  await app.boot()
  const kernel = app.make(ConsoleKernel)
  const code = await kernel.call(command, parameters)
  return { code, output: kernel.output() }
}

test('export writes the site to dist and says what it did', async () => {
  const base = writeApp(APP)
  const { code, output } = await oriel(base, 'export')
  expect(code).toBe(0)
  expect(existsSync(join(base, 'dist/index.html'))).toBe(true)
  expect(existsSync(join(base, 'dist/about.html'))).toBe(true)
  expect(output).toMatch(/Exported 2 pages to \[dist\] in \d+ ms\./)
  expect(output).toContain('Redirect /old → /about, not written.')
})

test('--output writes somewhere else', async () => {
  const base = writeApp(APP)
  expect((await oriel(base, 'export', { '--output': 'site' })).code).toBe(0)
  expect(existsSync(join(base, 'site/index.html'))).toBe(true)
  expect(existsSync(join(base, 'dist'))).toBe(false)
})

test('config/export.ts adds paths and picks the file names', async () => {
  const base = writeApp({ ...APP, 'config/export.ts': `export default { paths: ['/extra'], file_names: 'directory' }\n` })
  expect((await oriel(base, 'export')).code).toBe(0)
  expect(existsSync(join(base, 'dist/extra/index.html'))).toBe(true)
  expect(existsSync(join(base, 'dist/about/index.html'))).toBe(true)
})

test('a page that answers with an error stops the export and says which', async () => {
  const base = writeApp({ ...APP, 'config/export.ts': `export default { paths: ['/broken'] }\n` })
  const { code, output } = await oriel(base, 'export')
  expect(code).toBe(1)
  expect(output).toContain('[/broken] answered 500.')
  expect(existsSync(join(base, 'dist'))).toBe(false)
})
