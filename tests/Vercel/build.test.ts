import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { ScheduleImpl } from '@orieljs/console'
import { Schedule } from '@orieljs/contracts'
import { Application } from '@orieljs/framework'
import { afterEach, describe, expect, test } from 'vitest'
import { buildVercelOutput } from '../../src/Oriel/Vercel/build'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const SECRET = 'base64:dmVyY2VsLWZpeHR1cmUtc2VjcmV0LWtleS0zMmJ5dGU='

/** An app folder with a fake node_modules, as an installed Oriel app has. */
function writeApp(extra: Record<string, string> = {}): string {
  const base = mkdtempSync(join(import.meta.dirname, '.tmp-app-vercel-'))
  dirs.push(base)
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ name: 'site', type: 'module', dependencies: { 'tiny-dep': '1.0.0' }, devDependencies: { 'dev-only': '1.0.0' } }),
    'tsconfig.json': '{}',
    '.env': `APP_KEY=${SECRET}\n`,
    '.env.example': 'APP_KEY=\n',
    'bootstrap/app.ts': 'export {}\n',
    'app/Models/User.ts': 'export class User {}\n',
    'config/app.ts': 'export default {}\n',
    'routes/web.ts': 'export {}\n',
    'resources/views/welcome.tsx': 'export default function Welcome() { return null }\n',
    'vite.config.ts': 'export default {}\n',
    'public/robots.txt': 'User-agent: *\n',
    'public/build/manifest.json': '{}',
    'public/build/assets/app.css': 'body{}',
    'storage/logs/oriel.log': 'a log line\n',
    'tests/Feature/Example.test.ts': 'export {}\n',
    'node_modules/tiny-dep/package.json': JSON.stringify({ name: 'tiny-dep', version: '1.0.0', dependencies: { 'tiny-sub': '1.0.0' } }),
    'node_modules/tiny-dep/index.js': 'export default 1\n',
    'node_modules/tiny-sub/package.json': JSON.stringify({ name: 'tiny-sub', version: '1.0.0' }),
    'node_modules/tiny-sub/index.js': 'export default 2\n',
    'node_modules/dev-only/package.json': JSON.stringify({ name: 'dev-only', version: '1.0.0' }),
    ...extra,
  }
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(base, path)), { recursive: true })
    writeFileSync(join(base, path), content)
  }
  return base
}

/** Every file under a folder, relative to it, with `/`. */
function filesIn(folder: string, prefix = ''): string[] {
  return readdirSync(join(folder, prefix), { withFileTypes: true }).flatMap((entry) => {
    const path = prefix === '' ? entry.name : `${prefix}/${entry.name}`
    return entry.isDirectory() ? filesIn(folder, path) : [path]
  })
}

const build = (base: string, options: Parameters<typeof buildVercelOutput>[1] = {}) => buildVercelOutput(new Application(base), options)

describe('buildVercelOutput', () => {
  test("writes Vercel's build output: routes, static files and one Node function", async () => {
    const base = writeApp()
    await build(base)
    const output = join(base, '.vercel/output')
    expect(JSON.parse(readFileSync(join(output, 'config.json'), 'utf8'))).toEqual({
      version: 3,
      routes: [
        // The built assets' names change with their content, so they're cached for a year, as serve() does.
        { src: '^/build/assets/(.*)$', headers: { 'cache-control': 'public, max-age=31536000, immutable' }, continue: true },
        { handle: 'filesystem' },
        { src: '/(.*)', dest: '/index' },
      ],
    })
    expect(JSON.parse(readFileSync(join(output, 'functions/index.func/.vc-config.json'), 'utf8'))).toEqual({
      runtime: 'nodejs22.x',
      handler: 'index.mjs',
      launcherType: 'Nodejs',
      shouldAddHelpers: false,
      supportsResponseStreaming: true,
    })
    expect(filesIn(join(output, 'static')).sort()).toEqual(['build/assets/app.css', 'build/manifest.json', 'robots.txt'])
  })

  test("the function holds the app's code, the manifest, and its production dependencies only", async () => {
    const base = writeApp({ 'bootstrap/cache/classes.json': '{"version":1,"classes":{}}' })
    await build(base)
    const files = filesIn(join(base, '.vercel/output/functions/index.func'))
    for (const file of ['index.mjs', 'package.json', 'tsconfig.json', 'bootstrap/app.ts', 'bootstrap/cache/classes.json', 'app/Models/User.ts', 'config/app.ts', 'routes/web.ts', 'resources/views/welcome.tsx', 'public/build/manifest.json', 'node_modules/tiny-dep/index.js', 'node_modules/tiny-sub/index.js']) {
      expect(files, file).toContain(file)
    }
    for (const left of ['public/robots.txt', 'public/build/assets/app.css', 'storage/logs/oriel.log', 'tests/Feature/Example.test.ts', 'node_modules/dev-only/package.json', 'vite.config.ts']) {
      expect(files, left).not.toContain(left)
    }
  })

  test('leaves SQLite files out: local data stays local, and the function can only read them', async () => {
    const base = writeApp({ 'database/migrations/0001_create_users.ts': 'export {}\n', 'database/database.sqlite': 'local rows', 'database/database.sqlite-wal': 'wal', 'database/test.db': 'rows' })
    await build(base)
    const files = filesIn(join(base, '.vercel/output/functions/index.func'))
    expect(files).toContain('database/migrations/0001_create_users.ts')
    expect(files.filter((file) => file.startsWith('database/') && !file.startsWith('database/migrations/'))).toEqual([])
  })

  test('leaves index.ts and dotfiles out of static/ and keeps .well-known/', async () => {
    const base = writeApp({ 'public/index.ts': 'entry source\n', 'public/.htaccess': 'deny\n', 'public/.well-known/security.txt': 'Contact: x\n' })
    await build(base)
    const files = filesIn(join(base, '.vercel/output/static'))
    expect(files).not.toContain('index.ts')
    expect(files).not.toContain('.htaccess')
    expect(files).toContain('.well-known/security.txt')
  })

  test('leaves .env out: no secret reaches the output', async () => {
    const base = writeApp()
    await build(base)
    const output = join(base, '.vercel/output')
    const files = filesIn(output)
    expect(files.filter((file) => /(^|\/)\.env/.test(file))).toEqual([])
    for (const file of files) expect(readFileSync(join(output, file), 'utf8').includes(SECRET), file).toBe(false)
  })

  test('stops without built assets, and while the dev server runs', async () => {
    const unbuilt = writeApp()
    rmSync(join(unbuilt, 'public/build'), { recursive: true })
    await expect(build(unbuilt)).rejects.toThrow(/npm run build/)
    await expect(build(writeApp({ 'public/hot': 'http://localhost:5173' }))).rejects.toThrow(/npm run dev/)
  })

  test('an app without Vite needs no build', async () => {
    const base = writeApp()
    rmSync(join(base, 'vite.config.ts'))
    rmSync(join(base, 'public/build'), { recursive: true })
    await expect(build(base)).resolves.toMatchObject({ staticFiles: 1 })
  })

  test("warns that a build off Linux holds native packages Vercel can't run", async () => {
    const base = writeApp()
    const [warning] = (await build(base, { platform: 'darwin' })).warnings
    expect(warning).toContain('Built on macOS')
    expect(warning).toContain('Linux')
    expect((await build(base, { platform: 'win32' })).warnings[0]).toContain('Built on Windows')
    expect((await build(base, { platform: 'linux' })).warnings).toEqual([])
  })

  test("reports the function's size, and stops above the limit", async () => {
    const base = writeApp()
    const result = await build(base)
    const size = filesIn(join(base, '.vercel/output/functions/index.func')).reduce(
      (total, file) => total + statSync(join(base, '.vercel/output/functions/index.func', file)).size,
      0,
    )
    expect(result.functionBytes).toBe(size)
    await expect(build(base, { maxFunctionBytes: 10 })).rejects.toThrow(/larger than Vercel allows/)
    expect(existsSync(join(base, '.vercel/output/functions/index.func/index.mjs'))).toBe(true)
  })
})

/** A bare app with a schedule bound, as the console has after loading routes/console.ts. */
function withSchedule(base: string, define: (schedule: ScheduleImpl) => void): Application {
  const app = new Application(base)
  const schedule = new ScheduleImpl()
  define(schedule)
  app.instance(Schedule, schedule)
  return app
}

const cronsOf = (base: string) => (JSON.parse(readFileSync(join(base, '.vercel/output/config.json'), 'utf8')) as { crons?: unknown }).crons

describe('the cron for the schedule', () => {
  test("the schedule's cron is written when tasks are scheduled", async () => {
    const base = writeApp()
    await buildVercelOutput(withSchedule(base, (schedule) => void schedule.call(() => {}).dailyAt('02:00')))
    expect(cronsOf(base)).toEqual([{ path: '/_oriel/schedule', schedule: '0 3 * * *' }])
  })

  test('the cron option sets the expression', async () => {
    const base = writeApp()
    await buildVercelOutput(withSchedule(base, (schedule) => void schedule.call(() => {}).hourly()), { cron: '*/10 * * * *' })
    expect(cronsOf(base)).toEqual([{ path: '/_oriel/schedule', schedule: '*/10 * * * *' }])
  })

  test('no schedule, no cron; cron: false, none either', async () => {
    const bare = writeApp()
    await build(bare)
    expect(cronsOf(bare)).toBeUndefined()
    const off = writeApp()
    await buildVercelOutput(withSchedule(off, (schedule) => void schedule.call(() => {}).daily()), { cron: false })
    expect(cronsOf(off)).toBeUndefined()
  })

  test('tasks due more often than the cron are named in a warning', async () => {
    const base = writeApp()
    const { warnings } = await buildVercelOutput(
      withSchedule(base, (schedule) => {
        schedule.call(() => {}).everyFiveMinutes().name('ping')
        schedule.call(() => {}).dailyAt('02:00').name('digest')
      }),
    )
    const about = (name: string) => warnings.filter((warning) => warning.includes(name))
    expect(about('ping')).toHaveLength(1)
    expect(about('ping')[0]).toContain("once a day on Vercel's Hobby plan")
    expect(about('digest')).toEqual([])
  })
})
