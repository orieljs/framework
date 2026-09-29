import { Schedule } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { Command } from '../Command'
import { runDueEvents } from './scheduleEvents'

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
        await runDueEvents(schedule.dueEvents(now), this, now)
      }
      await sleep(Math.max(0, (minute + 1) * 60_000 - clock()) + 10)
    }
    return 0
  }
}
