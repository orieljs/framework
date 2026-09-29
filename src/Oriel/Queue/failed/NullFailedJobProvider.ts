import type { FailedJob, FailedJobProvider } from '@orieljs/contracts'

/** Forgets failed jobs (queue.failed.driver = 'null'). */
export class NullFailedJobProvider implements FailedJobProvider {
  async log(): Promise<string> {
    return ''
  }
  async all(): Promise<FailedJob[]> {
    return []
  }
  async find(): Promise<FailedJob | undefined> {
    return undefined
  }
  async forget(): Promise<boolean> {
    return false
  }
  async flush(): Promise<void> {}
}
