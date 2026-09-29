import { Schedule } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { Command } from '../Command'
import { runDueEvents } from './scheduleEvents'

export class ScheduleRunCommand extends Command {
  override readonly signature = 'schedule:run'
  override description = 'Run the scheduled commands'

  override async handle(): Promise<number> {
    const now = new Date()
    const due = inject(Schedule).dueEvents(now)
    if (due.length === 0) {
      this.info('No scheduled commands are ready to run.')
      return 0
    }
    await runDueEvents(due, this, now)
    return 0
  }
}
