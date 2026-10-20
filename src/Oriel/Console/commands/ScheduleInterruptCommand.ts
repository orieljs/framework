import { CacheManager } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { Command } from '../Command'
import { SCHEDULE_INTERRUPT_KEY } from './scheduleEvents'

/**
 * Laravel's schedule:interrupt: tells a running schedule:run (or schedule:work) to stop repeating its every-N-seconds
 * events for the rest of the minute, for a deploy. The signal lives in the cache until the minute ends.
 */
export class ScheduleInterruptCommand extends Command {
  override readonly signature = 'schedule:interrupt'
  override description = 'Interrupt the current schedule run'

  /** `now` is overridable so tests can say which minute it is. */
  constructor(private readonly clock: { now?: () => number } = {}) {
    super()
  }

  override async handle(): Promise<number> {
    const container = currentContainer()
    if (!container?.bound(CacheManager)) {
      this.error('The schedule interrupt needs a cache store: no CacheManager is bound.')
      return 1
    }
    const now = (this.clock.now ?? Date.now)()
    const secondsLeft = Math.max(1, Math.ceil(((Math.floor(now / 60_000) + 1) * 60_000 - now) / 1000))
    await container.make(CacheManager).put(SCHEDULE_INTERRUPT_KEY, true, secondsLeft)
    this.info('Broadcasting schedule interrupt signal.')
    return 0
  }
}
