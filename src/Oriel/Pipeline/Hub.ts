import type { Container, Pipeline, PipelineFactory } from '@orieljs/contracts'
import { BasePipeline } from './BasePipeline'

/** Laravel's Pipeline\Hub: hands out fresh pipelines. */
export class Hub implements PipelineFactory {
  constructor(private readonly container?: Container) {}

  make<T>(): Pipeline<T> {
    return new BasePipeline<T>(this.container)
  }
}
