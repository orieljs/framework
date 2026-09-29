import { Schedule } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { Command } from '../Command'
import type { ScheduledEventImpl } from '../Schedule'

export class ScheduleListCommand extends Command {
  override readonly signature = 'schedule:list'
  override description = 'List the scheduled commands'

  override handle(): number {
    const events = inject(Schedule).events()
    if (events.length === 0) {
      // Laravel's exact message: "tasks", not "commands".
      this.info('No scheduled tasks have been defined.')
      return 0
    }
    this.table(
      ['Command', 'Expression'],
      events.map((event) => [(event as ScheduledEventImpl).getSummary(), event.expression]),
    )
    return 0
  }
}
