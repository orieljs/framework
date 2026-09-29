import { GeneratorCommand } from './GeneratorCommand'
import { PROVIDER_STUB } from './stubs'

export class MakeProviderCommand extends GeneratorCommand {
  override readonly signature = 'make:provider {name} {--force}'
  override description = 'Create a new service provider class'
  protected override type(): string {
    return 'Providers'
  }
  protected override suffix(): string {
    return 'ServiceProvider'
  }
  protected override stub(): string {
    return PROVIDER_STUB
  }
}
