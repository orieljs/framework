import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Application } from '@orieljs/framework'
import { ConsoleKernel } from '@orieljs/framework/contracts'
import { afterEach, expect, test } from 'vitest'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function writeApp(files: Record<string, string>): string {
  const base = mkdtempSync(join(import.meta.dirname, '.tmp-app-vercel-command-'))
  dirs.push(base)
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(base, path)), { recursive: true })
    writeFileSync(join(base, path), content)
  }
  return base
}

const APP = {
  'package.json': JSON.stringify({ name: 'site', type: 'module', dependencies: {} }),
  'config/app.ts': `export default { name: 'Site', env: 'production', debug: false, url: 'https://site.test', key: 'base64:ZXhwb3J0LWZpeHR1cmUta2V5LTMyLWJ5dGVzLWxvbmc=' }\n`,
  'routes/web.ts': 'export {}\n',
  'public/robots.txt': 'User-agent: *\n',
}

async function oriel(base: string) {
  const app = await Application.configure({ basePath: base }).create()
  await app.boot()
  const kernel = app.make(ConsoleKernel)
  const code = await kernel.call('vercel:build')
  return { code, output: kernel.output() }
}

test("vercel:build writes Vercel's build output and says what it wrote", async () => {
  const base = writeApp(APP)
  const { code, output } = await oriel(base)
  expect(code).toBe(0)
  expect(existsSync(join(base, '.vercel/output/config.json'))).toBe(true)
  expect(output).toMatch(/Wrote \.vercel\/output: 1 static file, a function of \d+\.\d MB\./)
  expect(output.includes('only run on this kind of machine')).toBe(process.platform !== 'linux')
})

test('vercel:build says why it stopped', async () => {
  const base = writeApp({ ...APP, 'public/hot': 'http://localhost:5173' })
  const { code, output } = await oriel(base)
  expect(code).toBe(1)
  expect(output).toContain('npm run dev')
})

test('vercel:build --cron sets the expression of the cron it writes', async () => {
  const base = writeApp({ ...APP, 'routes/console.ts': `import { Schedule } from '@orieljs/framework'\nSchedule.call(() => {}).daily()\n` })
  const app = await Application.configure({ basePath: base }).withRouting({ web: 'routes/web.ts', console: 'routes/console.ts' }).create()
  await app.boot()
  const kernel = app.make(ConsoleKernel)
  await kernel.bootstrap()
  expect(await kernel.call('vercel:build', { '--cron': '*/10 * * * *' })).toBe(0)
  const config = JSON.parse(readFileSync(join(base, '.vercel/output/config.json'), 'utf8')) as { crons?: unknown }
  expect(config.crons).toEqual([{ path: '/_oriel/schedule', schedule: '*/10 * * * *' }])
})
