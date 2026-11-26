import { EventDispatcher, type Container, type Job, type QueueJob, type QueuePayload } from '@orieljs/contracts'

/** Laravel's JobQueued: a job was pushed onto a queue (the sync queue runs it instead, and dispatches none). */
export class JobQueued {
  constructor(
    readonly connectionName: string,
    readonly queue: string,
    readonly id: string,
    readonly job: Job,
    readonly payload: QueuePayload,
    readonly delay: number | undefined,
  ) {}
}

/** Laravel's JobProcessing: a worker (or the sync queue) is about to run a job. */
export class JobProcessing {
  constructor(
    readonly connectionName: string,
    readonly job: QueueJob,
  ) {}
}

/** Laravel's JobProcessed: a job ran without throwing. */
export class JobProcessed {
  constructor(
    readonly connectionName: string,
    readonly job: QueueJob,
  ) {}
}

/** Laravel's JobFailed: a job failed for good, with no attempts left (or was failed on purpose). */
export class JobFailed {
  constructor(
    readonly connectionName: string,
    readonly job: QueueJob,
    readonly exception: unknown,
  ) {}
}

/** Dispatches a queue event through the app's EventDispatcher, as Auth's events are; nothing without one. */
export async function dispatchQueueEvent(container: Container, event: object): Promise<void> {
  if (container.bound(EventDispatcher)) await container.make(EventDispatcher).dispatch(event)
}
