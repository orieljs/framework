import { Queueable } from '@orieljs/framework'

export class ImportCsv extends Queueable {
  constructor(public file: string) {
    super()
  }

  async handle(): Promise<void> {}
}
