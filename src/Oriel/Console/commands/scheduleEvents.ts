import type { ScheduledEvent as ScheduledEventContract } from '@orieljs/contracts'
import { CacheManager, MaintenanceMode } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import type { ScheduledEventImpl } from '../Schedule'

/** The subset of Command that the shared loop below needs to report progress and failures. */
interface EventReporter {
  info(message: string): void
  error(message: string): void
}

/** The cache key schedule:interrupt sets until the minute ends (Laravel's `illuminate:schedule:interrupt`). */
export const SCHEDULE_INTERRUPT_KEY = 'oriel:schedule:interrupt'

/** The clock the repetitions read and wait on; the commands take their own so tests can move time on. */
export interface ScheduleClock {
  now: () => number
  sleep: (ms: number) => Promise<void>
  /** schedule:work, once a signal stopped it: no further task starts. */
  stopped?: () => boolean
}

/** Runs one event with the loop's reporting: a failure is printed, never thrown. */
async function attempt(event: ScheduledEventImpl, io: EventReporter, startedAt: Date, checkedAt: Date): Promise<void> {
  io.info(`Running scheduled task: ${event.getSummaryForDisplay()}`)
  try {
    await event.run(startedAt, checkedAt)
  } catch (error) {
    io.error(`  Failed: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** Where a run's background events (`runInBackground()`) are kept, so they're awaited once the minute's work is done. */
type BackgroundRuns = Promise<void>[]

/** Starts one event: a foreground one is awaited in turn, a background one is kept and the loop moves on. */
async function start(event: ScheduledEventImpl, io: EventReporter, startedAt: Date, checkedAt: Date, background: BackgroundRuns): Promise<void> {
  const run = attempt(event, io, startedAt, checkedAt)
  if (event.isBackground()) background.push(run)
  else await run
}

const repeats = (event: ScheduledEventImpl): boolean => event.getRepeatSeconds() !== undefined

/** Whether the app is down for maintenance: the current container's driver, else false. A failed read is thrown. */
export async function downForMaintenance(): Promise<boolean> {
  const container = currentContainer()
  return container?.bound(MaintenanceMode) ? container.make(MaintenanceMode).active() : false
}

/** Laravel's clearInterruptSignal(): forgets an interrupt left from an earlier minute. A cache error is thrown. */
export async function clearInterrupt(): Promise<void> {
  const container = currentContainer()
  if (container?.bound(CacheManager)) await container.make(CacheManager).forget(SCHEDULE_INTERRUPT_KEY)
}

/** Laravel's shouldInterrupt(): whether schedule:interrupt has asked the running schedule to stop repeating. */
async function interrupted(): Promise<boolean> {
  const container = currentContainer()
  if (!container?.bound(CacheManager)) return false
  return (await container.make(CacheManager).get(SCHEDULE_INTERRUPT_KEY, false)) === true
}

/**
 * Laravel's repeatEvents(): until the minute `startedAt` falls in ends, runs each every-N-seconds event again once
 * N seconds have passed since its last run, checking every 100 ms, and stops early when schedule:interrupt is called.
 */
async function repeatEvents(repeating: ScheduledEventImpl[], io: EventReporter, startedAt: Date, clock: ScheduleClock, background: BackgroundRuns): Promise<void> {
  const endOfMinute = (Math.floor(startedAt.getTime() / 60_000) + 1) * 60_000
  while (clock.now() < endOfMinute) {
    for (const event of repeating) {
      if (clock.stopped?.() || (await interrupted())) return
      const now = clock.now()
      if (event.shouldRepeatNow(now)) await start(event, io, startedAt, new Date(now), background)
    }
    await clock.sleep(100)
  }
}

/**
 * The body of schedule:run, shared with schedule:work (Laravel's ScheduleRunCommand::handle()). `startedAt` is the
 * moment the events were found due.
 *
 * - When any due event repeats every few seconds, an old interrupt is cleared before anything runs, so one sent while
 *   the first pass runs still stops the repetitions.
 * - The first pass runs each due event once. One event throwing is reported and never stops the rest. Each event's
 *   repetitions count from when its own turn came, not from `startedAt`.
 * - Then the every-N-seconds events repeat until the minute ends (repeatEvents() above).
 * - Background events are started without being awaited in turn, so a long one never holds the repetitions back.
 *   They're awaited together at the end, also when a cache error stops the run, which is then thrown, as in Laravel.
 */
export async function runSchedule(events: ScheduledEventContract[], io: EventReporter, startedAt: Date, clock: ScheduleClock): Promise<void> {
  const due = events as ScheduledEventImpl[]
  const repeating = due.filter(repeats)
  if (repeating.length > 0) await clearInterrupt()
  const background: BackgroundRuns = []
  try {
    for (const event of due) {
      if (clock.stopped?.()) break
      await start(event, io, startedAt, new Date(clock.now()), background)
    }
    if (repeating.length > 0) await repeatEvents(repeating, io, startedAt, clock, background)
  } finally {
    await Promise.allSettled(background)
  }
}
