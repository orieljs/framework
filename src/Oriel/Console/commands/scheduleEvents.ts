import type { ScheduledEvent as ScheduledEventContract } from '@orieljs/contracts'
import type { ScheduledEventImpl } from '../Schedule'

/** The subset of Command that the shared loop below needs to report progress and failures. */
interface EventReporter {
  info(message: string): void
  error(message: string): void
}

function summaryOf(event: ScheduledEventContract): string {
  return (event as ScheduledEventImpl).getSummary()
}

/**
 * The per-event error-isolating loop shared by schedule:run and schedule:work. One event throwing is reported and
 * never stops the rest. `now` is the moment the events were found due, passed on to each run.
 *
 * Background events (`runInBackground()`) are started without being awaited in turn (the loop moves on to the next
 * event immediately) and only awaited together, via `Promise.allSettled`, after every due event has been started.
 * Each background run still gets the same try/catch error reporting as a foreground one, so a background failure
 * never escapes past this function.
 */
export async function runDueEvents(events: ScheduledEventContract[], io: EventReporter, now: Date): Promise<void> {
  const backgroundRuns: Promise<void>[] = []
  for (const event of events) {
    io.info(`Running scheduled task: ${summaryOf(event)}`)
    const attempt = async () => {
      try {
        await (event as ScheduledEventImpl).run(now)
      } catch (error) {
        io.error(`  Failed: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    if ((event as ScheduledEventImpl).isBackground()) {
      backgroundRuns.push(attempt())
    } else {
      await attempt()
    }
  }
  await Promise.allSettled(backgroundRuns)
}
