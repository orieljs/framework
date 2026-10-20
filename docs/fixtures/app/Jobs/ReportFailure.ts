import { Queueable } from '@orieljs/framework'

export class ReportFailure extends Queueable {
  constructor(public podcastId: number) {
    super()
  }

  async handle(): Promise<void> {}
}
