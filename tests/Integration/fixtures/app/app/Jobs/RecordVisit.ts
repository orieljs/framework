import { Queueable } from '@orieljs/framework'
import { Visit } from '../Models/Visit'

export class RecordVisit extends Queueable {
  constructor(public readonly path: string = '/') {
    super()
  }

  async handle(): Promise<void> {
    await Visit.create({ path: this.path })
  }
}
