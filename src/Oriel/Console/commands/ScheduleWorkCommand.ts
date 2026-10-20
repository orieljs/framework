import { Schedule } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { Command } from '../Command'
import { runSchedule } from './scheduleEvents'

export interface ScheduleWorkOptions {
  /** Overridable so tests don't wait on a real timer. */
  sleep?: (ms: number) => Promise<void>
  /** Overridable so tests can stop the otherwise-infinite loop. */
  signal?: AbortSignal
  /** Overridable so tests control the clock (milliseconds since the epoch). */
  now?: () => number
}

export class ScheduleWorkCommand extends Command {
  override readonly signature = 'schedule:work'
  override description = 'Start the schedule worker'

  constructor(private readonly workOptions: ScheduleWorkOptions = {}) {
    super()
  }

  override async handle(): Promise<number> {
    const schedule = inject(Schedule)
    const sleep = this.workOptions.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
    const clock = this.workOptions.now ?? Date.now
    this.info('Running scheduled tasks every minute.')
    let lastMinute: number | undefined
    while (!this.workOptions.signal?.aborted) {
      const time = clock()
      const minute = Math.floor(time / 60_000)
      // A timer can wake a little early, so each minute runs at most once, whenever the loop first sees it.
      if (minute !== lastMinute) {
        lastMinute = minute
        const now = new Date(time)
        // Laravel's worker starts a schedule:run each minute, so a run that fails (a cache that's down) is reported
        // and the worker goes on to the next minute.
        try {
          await runSchedule(schedule.dueEvents(now), this, now, { now: clock, sleep })
        } catch (error) {
          this.error(`The scheduled run failed: ${error instanceof Error ? error.message : String(error)}`)
        }
      }
      await sleep(Math.max(0, (minute + 1) * 60_000 - clock()) + 10)
    }
    return 0
  }
}
