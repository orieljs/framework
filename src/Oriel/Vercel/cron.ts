import { timingSafeEqual } from 'node:crypto'
import { inject } from '@orieljs/container'
import { CacheManager, ConsoleKernel, ExceptionHandler, Schedule } from '@orieljs/contracts'
import { CronExpressionParser } from 'cron-parser'

/** Where Vercel's cron calls the app; `oriel vercel:build` puts it in the cron entry. */
export const SCHEDULE_PATH = '/_oriel/schedule'

/** The cron `vercel:build` writes by default: daily at 03:00 UTC (Hobby runs a cron at most once a day). */
export const DEFAULT_CRON = '0 3 * * *'

const LAST_RUN = 'oriel:vercel:schedule:last'
const LOCK = 'oriel:vercel:schedule'

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } })

/** Vercel sends `Authorization: Bearer <CRON_SECRET>`; compared in constant time. */
function authorized(header: string | undefined, secret: string): boolean {
  const expected = Buffer.from(`Bearer ${secret}`)
  const given = Buffer.from(header ?? '')
  return given.length === expected.length && timingSafeEqual(given, expected)
}

/**
 * Where a trigger with no record starts: the trigger's fire time before the current one, so the first trigger covers
 * one full period, as every later one does (for a daily cron, yesterday's run time to now).
 */
export function previousTrigger(expression: string, now: Date): Date {
  const parsed = CronExpressionParser.parse(expression, { currentDate: new Date(now.getTime() + 60_000), tz: 'UTC' })
  parsed.prev()
  return parsed.prev().toDate()
}

/**
 * What Vercel's cron calls. Off (404) without `CRON_SECRET`; 401 for any other bearer token. Otherwise, holding a lock
 * so a doubled call runs nothing twice, it loads the app's schedule (a web request never has: routes/console.ts is the
 * console's) and runs every task due since the previous trigger, once each. A failing task is reported and counted,
 * and never stops the rest; the trigger is recorded either way. 200 `{ ran, failed: 0 }`, or 500 when any failed.
 */
export async function runVercelSchedule(authorization: string | undefined, options: { now?: () => Date; trigger?: string } = {}): Promise<Response> {
  const secret = process.env.CRON_SECRET
  if (!secret) return new Response('Not Found', { status: 404 })
  if (!authorized(authorization, secret)) return json({ error: 'Unauthorized' }, 401)

  const cache = inject(CacheManager)
  const lock = cache.lock(LOCK, 900)
  if (!(await lock.get())) return json({ ran: 0, failed: 0, skipped: 'busy' })
  try {
    await inject(ConsoleKernel).bootstrap()
    const now = options.now?.() ?? new Date()
    const last = await cache.get<string>(LAST_RUN)
    const from = last === undefined ? previousTrigger(options.trigger ?? process.env.ORIEL_VERCEL_CRON ?? DEFAULT_CRON, now) : new Date(last)
    const due = inject(Schedule).dueBetween(from, now)
    let failed = 0
    for (const event of due) {
      try {
        await event.run()
      } catch (error) {
        failed++
        await inject(ExceptionHandler).report(error)
      }
    }
    await cache.forever(LAST_RUN, now.toISOString())
    return json({ ran: due.length, failed }, failed > 0 ? 500 : 200)
  } finally {
    await lock.release()
  }
}
