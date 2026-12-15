import { setTimeout as delay } from 'node:timers/promises'
import { Schedule } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { Command } from '../Command'
import type { ScheduledEventImpl } from '../Schedule'
import { downForMaintenance, runSchedule } from './scheduleEvents'

/** Where SIGINT and SIGTERM come from: the process, or a test's emitter. */
type Signals = Pick<NodeJS.EventEmitter, 'once' | 'off'>

export interface ScheduleWorkOptions {
  /** Overridable so tests don't wait on a real timer. */
  sleep?: (ms: number) => Promise<void>
  /** Overridable so tests can stop the otherwise-infinite loop. */
  signal?: AbortSignal
  /** Overridable so tests control the clock (milliseconds since the epoch). */
  now?: () => number
  /** Overridable so tests can send SIGINT and SIGTERM. */
  signals?: Signals
}

export class ScheduleWorkCommand extends Command {
  override readonly signature = 'schedule:work'
  override description = 'Start the schedule worker'

  constructor(private readonly workOptions: ScheduleWorkOptions = {}) {
    super()
  }

  /**
   * Ctrl-C (SIGINT) or a deploy's SIGTERM stops it: no task starts after the signal, the overlap locks of the tasks still
   * running are released, and the command ends with 0. A task still running isn't waited for.
   */
  override async handle(): Promise<number> {
    const schedule = inject(Schedule)
    const signals = this.workOptions.signals ?? process
    let stopped = false
    const waiting = new AbortController()
    let stop!: () => void
    const stopping = new Promise<void>((resolve) => (stop = resolve))
    const onSignal = () => {
      stopped = true
      // The wait for the next minute ends too: its timer would keep the process alive.
      waiting.abort()
      stop()
    }
    signals.once('SIGINT', onSignal)
    signals.once('SIGTERM', onSignal)
    try {
      await Promise.race([this.work(schedule, () => stopped, waiting.signal), stopping])
      if (stopped) {
        for (const event of schedule.events()) await (event as Partial<ScheduledEventImpl>).releaseOverlapLock?.()
        this.info('Stopped.')
      }
    } finally {
      signals.off('SIGINT', onSignal)
      signals.off('SIGTERM', onSignal)
    }
    return 0
  }

  private async work(schedule: Schedule, stopped: () => boolean, stopping: AbortSignal): Promise<void> {
    const sleep = this.workOptions.sleep ?? ((ms: number) => delay(ms, undefined, { signal: stopping }).catch(() => undefined))
    const clock = this.workOptions.now ?? Date.now
    this.info('Running scheduled tasks every minute.')
    let lastMinute: number | undefined
    while (!this.workOptions.signal?.aborted && !stopped()) {
      const time = clock()
      const minute = Math.floor(time / 60_000)
      // A timer can wake a little early, so each minute runs at most once, whenever the loop first sees it.
      if (minute !== lastMinute) {
        lastMinute = minute
        const now = new Date(time)
        // Laravel's worker starts a schedule:run each minute, so a run that fails (a cache that's down) is reported
        // and the worker goes on to the next minute.
        try {
          await runSchedule(schedule.dueEvents(now, await downForMaintenance()), this, now, { now: clock, sleep, stopped })
        } catch (error) {
          this.error(`The scheduled run failed: ${error instanceof Error ? error.message : String(error)}`)
        }
      }
      if (stopped()) return
      await sleep(Math.max(0, (minute + 1) * 60_000 - clock()) + 10)
    }
  }
}
