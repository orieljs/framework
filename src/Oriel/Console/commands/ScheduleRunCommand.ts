import { Schedule } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { Command } from '../Command'
import { downForMaintenance, runSchedule, type ScheduleClock } from './scheduleEvents'

export class ScheduleRunCommand extends Command {
  override readonly signature = 'schedule:run'
  override description = 'Run the scheduled commands'

  /** `now` and `sleep` are overridable so tests don't wait out a real minute. */
  constructor(private readonly clock: Partial<ScheduleClock> = {}) {
    super()
  }

  override async handle(): Promise<number> {
    const clock: ScheduleClock = {
      now: this.clock.now ?? Date.now,
      sleep: this.clock.sleep ?? ((ms) => new Promise<void>((resolve) => setTimeout(resolve, ms))),
    }
    const now = new Date(clock.now())
    const due = inject(Schedule).dueEvents(now, await downForMaintenance())
    if (due.length === 0) {
      this.info('No scheduled commands are ready to run.')
      return 0
    }
    await runSchedule(due, this, now, clock)
    return 0
  }
}
