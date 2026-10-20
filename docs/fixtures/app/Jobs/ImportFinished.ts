import { Queueable } from '@orieljs/framework'

export class ImportFinished extends Queueable {
  async handle(): Promise<void> {}
}
