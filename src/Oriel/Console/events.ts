import type { ScheduledEvent } from '@orieljs/contracts'

/** Laravel's ScheduledTaskStarting: a due task is about to run (its filters passed, its locks taken). */
export class ScheduledTaskStarting {
  constructor(readonly task: ScheduledEvent) {}
}

/** Laravel's ScheduledTaskFinished: the task ran; `runtime` is in seconds, to two decimals. */
export class ScheduledTaskFinished {
  constructor(
    readonly task: ScheduledEvent,
    readonly runtime: number,
  ) {}
}

/** Laravel's ScheduledTaskFailed: the task threw, or exited non-zero (after its Finished, as Laravel's). */
export class ScheduledTaskFailed {
  constructor(
    readonly task: ScheduledEvent,
    readonly exception: unknown,
  ) {}
}

/** Laravel's ScheduledTaskSkipped: a when() or skip() filter held a due task back. */
export class ScheduledTaskSkipped {
  constructor(readonly task: ScheduledEvent) {}
}
