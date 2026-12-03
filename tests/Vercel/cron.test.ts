import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Application } from '@orieljs/framework'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

declare global {
  var cronRuns: string[]
}

/** An app whose routes/console.ts schedules a 02:00 task, an hourly one, a 04:00 one and one that throws when asked. */
function writeApp(): string {
  const base = mkdtempSync(join(import.meta.dirname, '.tmp-app-cron-'))
  const files: Record<string, string> = {
    'package.json': '{ "type": "module" }\n',
    'routes/web.ts': `import { Route } from '@orieljs/framework'\nRoute.get('/', () => 'home')\n`,
    'routes/console.ts': `import { Schedule } from '@orieljs/framework'
Schedule.call(() => void globalThis.cronRuns.push('daily-02')).dailyAt('02:00')
Schedule.call(() => void globalThis.cronRuns.push('hourly')).hourly()
Schedule.call(() => void globalThis.cronRuns.push('daily-04')).dailyAt('04:00')
Schedule.call(() => {
  if (globalThis.cronRuns.includes('fail')) throw new Error('boom')
}).hourly()
`,
    'config/cache.ts': `export default { default: 'array', stores: { array: { driver: 'array' } } }\n`,
    // The failing task is reported; a file log would land after the folder is gone.
    'config/logging.ts': `export default { default: 'null', channels: { null: { driver: 'null' } } }\n`,
  }
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(base, path)), { recursive: true })
    writeFileSync(join(base, path), contents)
  }
  return base
}

let base: string
let app: Application
const get = (authorization?: string, schedule?: string) =>
  app.handle(
    new Request('http://localhost/_oriel/schedule', {
      headers: { ...(authorization === undefined ? {} : { authorization }), ...(schedule === undefined ? {} : { 'x-vercel-cron-schedule': schedule }) },
    }),
  )

beforeAll(() => void (base = writeApp()))
afterAll(() => rmSync(base, { recursive: true, force: true }))

beforeEach(async () => {
  globalThis.cronRuns = []
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.stubEnv('CRON_SECRET', 'the-secret')
  vi.stubEnv('ORIEL_VERCEL_CRON', '0 3 * * *')
  app = await Application.configure({ basePath: base }).withRouting({ web: 'routes/web.ts', console: 'routes/console.ts' }).create()
  await app.boot()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('the Vercel Cron route', () => {
  test('without CRON_SECRET the route is off', async () => {
    vi.stubEnv('CRON_SECRET', '')
    expect((await get('Bearer the-secret')).status).toBe(404)
  })

  // Guard: pins the docs' claim that evenInMaintenanceMode() can't run on Vercel while the app is down.
  test('while the app is down the cron route answers 503 and runs nothing', async () => {
    vi.setSystemTime(new Date('2026-11-02T03:20Z'))
    await app.maintenanceMode().activate({ status: 503 })
    try {
      expect((await get('Bearer the-secret')).status).toBe(503)
      expect(globalThis.cronRuns).toEqual([])
    } finally {
      await app.maintenanceMode().deactivate()
    }
  })

  test('a wrong or missing bearer token is 401 and runs nothing', async () => {
    vi.setSystemTime(new Date('2026-11-02T03:20Z'))
    expect((await get('Bearer nope')).status).toBe(401)
    expect((await get()).status).toBe(401)
    expect(globalThis.cronRuns).toEqual([])
  })

  test('the first trigger looks back one trigger period', async () => {
    vi.setSystemTime(new Date('2026-11-02T03:20Z'))
    const response = await get('Bearer the-secret')
    expect(response.status).toBe(200)
    // One full trigger period, as every later trigger covers: yesterday's 03:00 to now, so the 04:00 task is in it.
    expect(await response.json()).toEqual({ ran: 4, failed: 0 })
    expect(globalThis.cronRuns.sort()).toEqual(['daily-02', 'daily-04', 'hourly'])
  })

  test('the next trigger runs only what fell due since the last', async () => {
    vi.setSystemTime(new Date('2026-11-02T03:20Z'))
    await get('Bearer the-secret')
    globalThis.cronRuns = []
    vi.setSystemTime(new Date('2026-11-02T03:40Z'))
    expect(await (await get('Bearer the-secret')).json()).toEqual({ ran: 0, failed: 0 })
    vi.setSystemTime(new Date('2026-11-03T03:05Z'))
    await get('Bearer the-secret')
    expect(globalThis.cronRuns.sort()).toEqual(['daily-02', 'daily-04', 'hourly'])
  })

  test("the trigger's period comes from Vercel's x-vercel-cron-schedule header", async () => {
    vi.setSystemTime(new Date('2026-11-02T03:20Z'))
    // An hourly cron: the first trigger looks back to 02:00 (exclusive), so the 02:00 task isn't owed.
    await get('Bearer the-secret', '0 * * * *')
    expect(globalThis.cronRuns).toEqual(['hourly'])
  })

  test('a doubled trigger runs nothing twice', async () => {
    vi.setSystemTime(new Date('2026-11-02T03:20Z'))
    await Promise.all([get('Bearer the-secret'), get('Bearer the-secret')])
    expect(globalThis.cronRuns.sort()).toEqual(['daily-02', 'daily-04', 'hourly'])
  })

  test("a failing task doesn't stop the rest", async () => {
    globalThis.cronRuns = ['fail']
    vi.setSystemTime(new Date('2026-11-02T03:20Z'))
    const response = await get('Bearer the-secret')
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ ran: 4, failed: 1 })
    expect(globalThis.cronRuns).toContain('daily-02')
    vi.setSystemTime(new Date('2026-11-02T03:40Z'))
    expect(await (await get('Bearer the-secret')).json()).toEqual({ ran: 0, failed: 0 })
  })
})
