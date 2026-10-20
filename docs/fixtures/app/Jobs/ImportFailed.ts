import { Queueable } from '@orieljs/framework'

export class ImportFailed extends Queueable {
  async handle(): Promise<void> {}
}
