import type { Job, QueueJob } from '@orieljs/contracts'
import { QueueBase } from './QueueBase'

/** Discards every job (Laravel's `null` driver). */
export class NullQueue extends QueueBase {
  override async push(_job: Job): Promise<string> {
    return ''
  }

  override async later(_delaySeconds: number, _job: Job): Promise<string> {
    return ''
  }

  async pushRaw(): Promise<string> {
    return ''
  }

  async pop(): Promise<QueueJob | undefined> {
    return undefined
  }

  async size(): Promise<number> {
    return 0
  }

  async clear(): Promise<number> {
    return 0
  }
}
