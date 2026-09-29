import { PipelineFactory, type Application, type ServiceProvider } from '@orieljs/contracts'
import { Hub } from './Hub'

/**
 * Implements the ServiceProvider contract directly: Pipeline depends only on contracts and container
 * (no @orieljs/support), so it can't extend the support base class.
 */
export class PipelineServiceProvider implements ServiceProvider {
  constructor(protected readonly app: Application) {}

  register(): void {
    this.app.singleton(PipelineFactory, (container) => new Hub(container))
  }
}
