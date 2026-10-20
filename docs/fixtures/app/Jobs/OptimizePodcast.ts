import { Queueable } from '@orieljs/framework'
import type { Podcast } from '../Models/Podcast'

export class OptimizePodcast extends Queueable {
  constructor(public podcast: Podcast) {
    super()
  }

  async handle(): Promise<void> {}
}
